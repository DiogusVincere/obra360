-- US-18: fila do e-mail "nova atualização" aos clientes vinculados à obra. ADR-0015 (PROPOSTO, não aceito): fila no banco,
-- envio por Edge Function (email-dispatch), idempotente, corpo só com o nome da obra e o link.
--
-- [HIPÓTESE R13] Padrão conservador, sem resposta do produto: um e-mail por atualização publicada, só para clientes ativos
-- vinculados à obra, remetente pelo nome do produto (configuração da função).
--
-- Tudo nasce DESLIGADO: app.email_settings.updates_enabled = false. Desligado, nada entra na fila e nada sai; as funções
-- respondem como se não houvesse trabalho. Ligar é um UPDATE manual (roteiro de implantação, seção 4b), depois do domínio.
--
-- Regras:
-- - Publicação real: a varredura (email_enqueue_updates) só enfileira atualização com published_at <= now() e sem
--   archived_at. Atualização agendada entra na fila quando o horário chega, não quando é cadastrada.
-- - Idempotência: unique (update_id, recipient_profile_id). A mesma atualização nunca gera dois pedidos para a mesma pessoa,
--   e o id do pedido vai ao provedor como chave de idempotência.
-- - Despublicada (arquivada) antes do envio: o pedido pendente vira 'cancelled' na reserva e não sai.
-- - Sem dado pessoal na fila: guarda só o id do perfil. O endereço é lido de auth.users no momento da reserva, devolvido
--   só ao service_role, e nunca gravado de novo.
-- - Destinatário: a mesma regra do portal (cliente vinculado e ativo, obra não arquivada, empresa não arquivada nem
--   suspensa), na entrada da fila e de novo na reserva, feita item a item logo antes do envio.
-- - Reservar não é enviar: email_start_send marca o começo de cada envio. Só ele gasta tentativa e só envio começado
--   pode ficar incerto; reserva cuja resposta se perdeu volta à fila como se nada tivesse acontecido.
-- - Resultado incerto (tempo esgotado, 5xx, função interrompida no meio do envio): a chave de idempotência do Resend vale 24 h. Passadas
--   23 h da primeira tentativa incerta, o pedido não é reenviado e termina em 'failed/result_unknown'.
-- - 401, 403 e 429 são recusa certa e não gastam tentativa: o pedido espera a configuração ou o limite voltar.
-- - Atraso, não perda: o limite diário (daily_limit, padrão 100 = camada gratuita do Resend, conferir na data) limita a
--   reserva; o resto espera. Falha do provedor reagenda com espera crescente, até 5 tentativas.
-- - Janela: só atualizações publicadas depois de enabled_since e nas últimas 48 h. Ligar o recurso não dispara histórico.
--
-- Reversão:
--   drop function public.email_enqueue_updates(), public.email_claim_batch(uuid, int), public.email_start_send(uuid, uuid),
--     public.email_mark_sent(uuid, uuid), public.email_mark_failed(uuid, uuid, text, boolean);
--   drop function app.email_is_recipient(uuid, uuid, uuid);
--   drop table app.email_outbox; drop table app.email_settings;

create table app.email_settings (
  singleton boolean primary key default true check (singleton),
  updates_enabled boolean not null default false,
  enabled_since timestamptz,
  daily_limit int not null default 100 check (daily_limit between 1 and 100000),
  check (not updates_enabled or enabled_since is not null)
);
insert into app.email_settings (singleton) values (true);
alter table app.email_settings enable row level security;
alter table app.email_settings force row level security;
revoke all on app.email_settings from public, anon, authenticated, service_role;

create table app.email_outbox (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  project_id uuid not null,
  update_id uuid not null,
  recipient_profile_id uuid not null references public.profiles(id),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'cancelled', 'failed')),
  attempts int not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  lease uuid,
  lease_until timestamptz,
  sending_since timestamptz,
  uncertain_at timestamptz,
  sent_at timestamptz,
  error_code text check (error_code is null or error_code ~ '^[a-z0-9_]{1,40}$'),
  unique (update_id, recipient_profile_id),
  foreign key (organization_id, project_id, update_id)
    references public.project_updates(organization_id, project_id, id)
);
create index email_outbox_work_idx on app.email_outbox (status, next_attempt_at);
create index email_outbox_sent_idx on app.email_outbox (sent_at) where status = 'sent';
alter table app.email_outbox enable row level security;
alter table app.email_outbox force row level security;
-- Sem política e sem concessão: ninguém da aplicação lê nem grava; só as funções abaixo (security definer).
revoke all on app.email_outbox from public, anon, authenticated, service_role;
create trigger set_updated_at before update on app.email_outbox
  for each row execute function app.set_updated_at();

-- Quem pode receber agora: a regra do portal (app.can_access_portal_project) para um perfil que não é o da sessão.
create function app.email_is_recipient(p_org uuid, p_project uuid, p_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.project_clients pc
    join public.clients c on c.organization_id = pc.organization_id and c.id = pc.client_id
      and c.archived_at is null and c.profile_id = p_profile
    join public.organization_members m on m.organization_id = c.organization_id and m.profile_id = c.profile_id
      and m.role = 'client' and m.status = 'active'
    join public.projects p on p.organization_id = pc.organization_id and p.id = pc.project_id
      and p.archived_at is null and p.status <> 'archived'
    join public.organizations o on o.id = pc.organization_id and o.archived_at is null and o.suspended_at is null
    where pc.organization_id = p_org and pc.project_id = p_project and pc.archived_at is null
  );
$$;
revoke execute on function app.email_is_recipient(uuid, uuid, uuid) from public, anon, authenticated;

-- Varredura: enfileira as atualizações já publicadas. Devolve quantos pedidos novos entraram.
create function public.email_enqueue_updates()
returns int language plpgsql security definer set search_path = '' as $$
declare v_since timestamptz; v_count int;
begin
  select s.enabled_since into v_since from app.email_settings s where s.updates_enabled;
  if v_since is null then return 0; end if;
  insert into app.email_outbox (organization_id, project_id, update_id, recipient_profile_id)
  select distinct u.organization_id, u.project_id, u.id, c.profile_id
  from public.project_updates u
  join public.project_clients pc on pc.organization_id = u.organization_id and pc.project_id = u.project_id
  join public.clients c on c.organization_id = pc.organization_id and c.id = pc.client_id and c.profile_id is not null
  where u.published_at <= now() and u.published_at >= greatest(v_since, now() - interval '48 hours')
    and u.archived_at is null and app.email_is_recipient(u.organization_id, u.project_id, c.profile_id)
  on conflict (update_id, recipient_profile_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Reserva um lote para envio. Cancela o que não deve mais sair, respeita o limite diário e devolve o endereço só aqui.
create function public.email_claim_batch(p_lease uuid, p_limit int default 20)
returns table (outbox_id uuid, organization_id uuid, project_id uuid, project_name text, recipient_email text)
language plpgsql security definer set search_path = '' as $$
declare v_limit int; v_budget int;
begin
  if p_lease is null then raise exception 'Reserva obrigatória' using errcode = '22023'; end if;
  select s.daily_limit into v_limit from app.email_settings s where s.updates_enabled;
  if v_limit is null then return; end if;

  -- Duas invocações ao mesmo tempo não somam o orçamento diário duas vezes.
  perform pg_advisory_xact_lock(hashtext('app.email_outbox.claim'));

  -- Reserva vencida com envio começado: a função pode ter enviado e morrido antes de marcar. Incerto desde o começo.
  update app.email_outbox o set uncertain_at = coalesce(o.uncertain_at, o.sending_since)
  where o.status = 'sending' and o.lease_until <= now() and o.sending_since is not null;

  -- Antes de sair (pendente, ou 'sending' com reserva vencida), o pedido é revalidado: atualização despublicada
  -- (arquivada), obra ou empresa inativa, ou cliente que deixou de estar vinculado e ativo não recebem.
  update app.email_outbox o set status = 'cancelled', lease = null, lease_until = null,
    error_code = case when exists (select 1 from public.project_updates u where u.id = o.update_id
      and u.published_at <= now() and u.archived_at is null) then 'not_linked' else 'not_published' end
  where (o.status = 'pending' or (o.status = 'sending' and o.lease_until <= now())) and (
    not exists (select 1 from public.project_updates u where u.id = o.update_id
      and u.published_at <= now() and u.archived_at is null)
    or not app.email_is_recipient(o.organization_id, o.project_id, o.recipient_profile_id));
  update app.email_outbox o set status = 'failed', lease = null, lease_until = null, error_code = 'no_address'
  where (o.status = 'pending' or (o.status = 'sending' and o.lease_until <= now())) and not exists (
    select 1 from auth.users a where a.id = o.recipient_profile_id and nullif(trim(a.email), '') is not null);
  update app.email_outbox o set status = 'failed', lease = null, lease_until = null, error_code = 'result_unknown'
  where (o.status = 'pending' or (o.status = 'sending' and o.lease_until <= now()))
    and o.uncertain_at <= now() - interval '23 hours';
  update app.email_outbox o set status = 'failed', lease = null, lease_until = null, error_code = 'max_attempts'
  where o.attempts >= 5 and (o.status = 'pending' or (o.status = 'sending' and o.lease_until <= now()));

  select v_limit - count(*) into v_budget from app.email_outbox o
  where (o.status = 'sent' and o.sent_at > now() - interval '24 hours')
     or (o.status = 'sending' and o.lease_until > now());
  v_budget := least(greatest(coalesce(p_limit, 20), 1), 100, v_budget);
  if v_budget <= 0 then return; end if;

  return query
  with picked as (
    select o.id from app.email_outbox o
    where ((o.status = 'pending' and o.next_attempt_at <= now())
       or (o.status = 'sending' and o.lease_until <= now()))
      -- Os mesmos filtros do cancelamento acima: um desvínculo confirmado entre os dois comandos não passa.
      and exists (select 1 from public.project_updates u where u.id = o.update_id
        and u.published_at <= now() and u.archived_at is null)
      and app.email_is_recipient(o.organization_id, o.project_id, o.recipient_profile_id)
    order by o.created_at, o.id
    limit v_budget
    for update skip locked
  ), claimed as (
    update app.email_outbox o set status = 'sending', lease = p_lease, lease_until = now() + interval '5 minutes',
      sending_since = null
    from picked where o.id = picked.id
    returning o.id, o.organization_id, o.project_id, o.recipient_profile_id
  )
  select c.id, c.organization_id, c.project_id, p.name, a.email::text
  from claimed c
  join public.projects p on p.organization_id = c.organization_id and p.id = c.project_id
  join auth.users a on a.id = c.recipient_profile_id;
end;
$$;

-- Logo antes de chamar o provedor. Revalida o destinatário (o desvínculo pode ter vindo depois da reserva) e cancela o que
-- não vale mais. Falso: não envie.
create function public.email_start_send(p_outbox uuid, p_lease uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update app.email_outbox o set status = 'cancelled', lease = null, lease_until = null,
    error_code = case when exists (select 1 from public.project_updates u where u.id = o.update_id
      and u.published_at <= now() and u.archived_at is null) then 'not_linked' else 'not_published' end
  where o.id = p_outbox and o.lease = p_lease and o.status = 'sending' and o.sending_since is null and (
    not exists (select 1 from public.project_updates u where u.id = o.update_id
      and u.published_at <= now() and u.archived_at is null)
    or not app.email_is_recipient(o.organization_id, o.project_id, o.recipient_profile_id));
  update app.email_outbox set sending_since = now(), attempts = attempts + 1, lease_until = now() + interval '5 minutes'
  where id = p_outbox and lease = p_lease and status = 'sending' and lease_until > now() and sending_since is null;
  return found;
end;
$$;

create function public.email_mark_sent(p_outbox uuid, p_lease uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update app.email_outbox set status = 'sent', sent_at = now(), lease = null, lease_until = null, sending_since = null,
    error_code = null
  where id = p_outbox and lease = p_lease and status = 'sending';
end;
$$;

-- p_retry: falha temporária (volta à fila com espera crescente); permanente (endereço recusado) encerra o pedido.
-- 401, 403 e 429 são recusa certa do provedor (chave, domínio ou limite): não gastam tentativa nem contam como incerto.
create function public.email_mark_failed(p_outbox uuid, p_lease uuid, p_code text, p_retry boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_refused boolean;
begin
  if p_code is null or p_code !~ '^[a-z0-9_]{1,40}$' then p_code := 'provider_error'; end if;
  v_refused := p_code in ('http_401', 'http_403', 'http_429');
  update app.email_outbox set
    status = case when p_retry and (v_refused or attempts < 5) then 'pending' else 'failed' end,
    attempts = case when v_refused then greatest(attempts - 1, 0) else attempts end,
    next_attempt_at = now() + interval '10 minutes' * greatest(attempts, 1),
    uncertain_at = case when v_refused then uncertain_at else coalesce(uncertain_at, sending_since) end,
    sending_since = null, lease = null, lease_until = null, error_code = p_code
  where id = p_outbox and lease = p_lease and status = 'sending';
end;
$$;

revoke execute on function public.email_enqueue_updates(), public.email_claim_batch(uuid, int),
  public.email_start_send(uuid, uuid), public.email_mark_sent(uuid, uuid), public.email_mark_failed(uuid, uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.email_enqueue_updates(), public.email_claim_batch(uuid, int),
  public.email_start_send(uuid, uuid), public.email_mark_sent(uuid, uuid), public.email_mark_failed(uuid, uuid, text, boolean) to service_role;

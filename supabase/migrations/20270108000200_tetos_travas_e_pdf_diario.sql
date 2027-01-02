-- Tetos do plano gratuito, segunda rodada: travas contra pedidos simultâneos, espaço por pessoa, tamanho da EAP em
-- qualquer inserção, cota diária de PDF e tamanho do nome da obra.
--
-- 1. create_organization: trava por pessoa antes de contar as empresas (limite de 3).
-- 2. Espaço: além do teto por empresa e do global, um teto para a soma das empresas criadas pela mesma pessoa
--    (organizations.created_by), em app.storage_owner_limit() (300 MB). P0507.
-- 3. EAP: o teto de itens (app.wbs_max_nodes()) vale em toda inserção em wbs_nodes (gatilho por comando, com a tabela
--    de transição), não só ao duplicar. Cobre o modelo aplicado e a inserção direta.
-- 4. take_progress_snapshot: trava por obra antes de contar os 20 registros por hora.
-- 5. PDF: o navegador do plano gratuito da Cloudflare tem uma cota diária para todas as empresas. Cada tentativa de
--    gerar PDF (relatório ou RDO, inclusive repetir o mesmo relatório depois de uma falha) conta em
--    app.pdf_render_attempts; teto por empresa e global por dia UTC (app.pdf_daily_limits()), P0429 com a hora em que a
--    cota renova (21h de Brasília = 0h UTC).
-- 6. projects.name até 200 caracteres e code até 60 (os mesmos do formulário), NOT VALID: dado antigo não é conferido.
--
-- Reversão: recriar create_organization (20270105000100), app.assert_storage_room, take_progress_snapshot e
-- prepare_report_pdf (20270107000300) e prepare_rdo_pdf (20261214000200) a partir das migrações anteriores;
-- drop trigger wbs_nodes_max_nodes on public.wbs_nodes; drop function app.wbs_nodes_check_max(),
-- app.assert_pdf_daily_quota(uuid, uuid, text), app.pdf_daily_limits(), app.storage_owner_limit();
-- drop table app.pdf_render_attempts; alter table public.projects drop constraint projects_name_length,
-- drop constraint projects_code_length.

-- ---------------------------------------------------------------- 1. empresas por pessoa
create or replace function public.create_organization(
  p_name text,
  p_document_ids uuid[],
  p_legal_name text default null,
  p_cnpj text default null,
  p_full_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_doc uuid;
  v_docs uuid[];
  v_cnpj text;
begin
  perform app.assert_verified_user();
  -- Dois pedidos ao mesmo tempo contariam as mesmas empresas: a trava por pessoa serializa a contagem.
  perform pg_advisory_xact_lock(hashtextextended('create-organization:' || v_uid, 0));
  if (select count(*) from public.organizations o where o.created_by = v_uid) >= 3 then
    raise exception 'Limite de organizações por usuário atingido' using errcode = 'check_violation';
  end if;
  v_docs := app.assert_latest_documents(p_document_ids, array['terms', 'privacy', 'dpa']::public.legal_document_kind[]);

  -- CNPJ alfanumérico (IN RFB 2.229/2024): mesma normalização de app.mask_client_document; dígito verificador não é calculado.
  v_cnpj := nullif(upper(regexp_replace(trim(coalesce(p_cnpj, '')), '[./ -]', '', 'g')), '');
  if v_cnpj is not null and v_cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$' then
    raise exception 'Confira o formato do CNPJ' using errcode = 'check_violation';
  end if;

  insert into public.organizations (name, legal_name, cnpj, created_by)
  values (trim(p_name), nullif(trim(p_legal_name), ''), v_cnpj, v_uid)
  returning id into v_org;

  insert into public.organization_members (organization_id, profile_id, role, can_validate, can_publish, can_manage_users, created_by)
  values (v_org, v_uid, 'admin', true, true, true, v_uid);

  if nullif(trim(p_full_name), '') is not null then
    update public.profiles set full_name = trim(p_full_name) where id = v_uid;
  end if;

  foreach v_doc in array v_docs loop
    perform app.record_acceptance(v_org, v_doc);
  end loop;
  return v_org;
end;
$$;

-- ---------------------------------------------------------------- 2. espaço por pessoa
-- Teto da soma das empresas criadas pela mesma pessoa (em bytes). Testes podem trocar esta função na transação.
create function app.storage_owner_limit()
returns bigint language sql stable set search_path = '' as $$ select 314572800::bigint $$;  -- 300 MB


create or replace function app.assert_storage_room(p_org uuid, p_incoming bigint, p_pending boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_limit record;
  v_org bigint;
  v_all bigint;
  v_owner uuid;
  v_mine bigint;
begin
  select * into v_limit from app.storage_limits();
  select o.created_by into v_owner from public.organizations o where o.id = p_org;
  -- Ordem fixa das travas: global, pessoa, empresa.
  perform pg_advisory_xact_lock(hashtextextended('storage-quota:global', 0));
  if v_owner is not null then
    perform pg_advisory_xact_lock(hashtextextended('storage-quota:owner:' || v_owner, 0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended('storage-quota:org:' || p_org, 0));
  v_org := app.storage_used(p_org, p_pending);
  if v_org + p_incoming > v_limit.org_bytes then
    raise exception 'O espaço de arquivos da sua empresa está cheio (% MB de % MB usados no plano gratuito). Fale com o suporte do Obra360 para ampliar o espaço. Suas obras, RDOs e relatórios continuam disponíveis para consulta.',
      round(v_org / 1048576.0), v_limit.org_bytes / 1048576 using errcode = 'P0507';
  end if;
  -- Até 3 empresas por pessoa: cada uma com o seu teto não pode somar o triplo do espaço.
  if v_owner is not null then
    select coalesce(sum(app.storage_used(o.id, p_pending)), 0) into v_mine
    from public.organizations o where o.created_by = v_owner;
    if v_mine + p_incoming > app.storage_owner_limit() then
      raise exception 'O espaço de arquivos das empresas criadas pela mesma pessoa está cheio (% MB de % MB somando todas elas, no plano gratuito). Fale com o suporte do Obra360 para ampliar o espaço. Suas obras, RDOs e relatórios continuam disponíveis para consulta.',
        round(v_mine / 1048576.0), app.storage_owner_limit() / 1048576 using errcode = 'P0507';
    end if;
  end if;
  -- Sem as reservas: envios abandonados de uma empresa não podem travar as outras. O registro confere o tamanho real.
  v_all := app.storage_used(null, false);
  if v_all + p_incoming > v_limit.global_bytes then
    raise exception 'O espaço de arquivos do Obra360 está no limite neste momento, e isso não é problema só da sua empresa. Fale com o suporte do Obra360. Suas obras, RDOs e relatórios continuam disponíveis para consulta.'
      using errcode = 'P0507';
  end if;
end;
$$;

-- ---------------------------------------------------------------- 3. tamanho da EAP em toda inserção
-- Por comando: uma contagem por obra tocada, não por linha. A trava da obra (wbs_nodes_before_write) serializa as
-- inserções concorrentes, então a contagem vê o que os outros gravaram.
create function app.wbs_nodes_check_max()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from (select distinct n.organization_id, n.project_id from new_rows n) p
    where (select count(*) from public.wbs_nodes w
           where w.organization_id = p.organization_id and w.project_id = p.project_id) > app.wbs_max_nodes()
  ) then
    raise exception 'A EAP desta obra não pode passar de % itens.', app.wbs_max_nodes() using errcode = 'check_violation';
  end if;
  return null;
end;
$$;
create trigger wbs_nodes_max_nodes after insert on public.wbs_nodes
  referencing new table as new_rows for each statement execute function app.wbs_nodes_check_max();


-- ---------------------------------------------------------------- 4. registros de progresso
create or replace function public.take_progress_snapshot(p_project uuid, p_kind public.progress_snapshot_kind default 'manual')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  proj public.projects;
begin
  select * into proj from public.projects where id = p_project for share;
  if not found or not app.can_manage_projects(proj.organization_id) then
    raise exception 'Sem permissão para registrar snapshot' using errcode = 'insufficient_privilege';
  end if;
  if p_kind = 'weekly' then
    raise exception 'Snapshot semanal é gerado pelo sistema' using errcode = 'check_violation';
  end if;
  if not app.project_open_for_wbs(proj.organization_id, p_project) then
    raise exception 'Obra arquivada ou cancelada não recebe snapshot' using errcode = 'check_violation';
  end if;
  -- for share não impede duas contagens ao mesmo tempo: a trava da obra serializa a cota.
  perform pg_advisory_xact_lock(hashtextextended('progress-snapshot:' || p_project, 0));
  if (select count(*) from public.progress_snapshots s
      where s.organization_id = proj.organization_id and s.project_id = p_project and s.kind <> 'weekly'
        and s.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Muitos registros de progresso desta obra na última hora. Tente mais tarde.' using errcode = 'P0429';
  end if;
  return app.snapshot_project(p_project, p_kind);
end;
$$;

-- ---------------------------------------------------------------- 5. cota diária de PDF
create table app.pdf_render_attempts (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  kind text not null check (kind in ('report', 'rdo')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id)
);
alter table app.pdf_render_attempts enable row level security;
alter table app.pdf_render_attempts force row level security;
revoke all on app.pdf_render_attempts from public, anon, authenticated, service_role;
create index pdf_render_attempts_org_idx on app.pdf_render_attempts (organization_id, created_at);
create index pdf_render_attempts_day_idx on app.pdf_render_attempts (created_at);

-- Tentativas por dia UTC (a cota do navegador renova às 0h UTC). Conferir na data os limites do plano da Cloudflare:
-- 10 min de navegador por dia; um PDF leva de alguns segundos a 1 min. Testes podem trocar esta função na transação.
create function app.pdf_daily_limits()
returns table (org_per_day int, global_per_day int)
language sql stable set search_path = '' as $$ select 15, 40 $$;

-- Conta a tentativa de geração (relatório e RDO somados) ou recusa com P0429. Trava global: as tentativas do dia
-- inteiro são serializadas (poucas por dia). Sempre a última trava pedida por quem chama.
create function app.assert_pdf_daily_quota(p_org uuid, p_actor uuid, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_limit record;
  v_day timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  select * into v_limit from app.pdf_daily_limits();
  perform pg_advisory_xact_lock(hashtextextended('pdf-daily:global', 0));
  if (select count(*) from app.pdf_render_attempts a where a.organization_id = p_org and a.created_at >= v_day)
      >= v_limit.org_per_day then
    raise exception 'Sua empresa chegou ao limite de % PDFs por dia (relatórios e RDOs somados) do plano gratuito. Tente de novo depois das 21h (horário de Brasília), quando a cota renova.',
      v_limit.org_per_day using errcode = 'P0429';
  end if;
  if (select count(*) from app.pdf_render_attempts a where a.created_at >= v_day) >= v_limit.global_per_day then
    raise exception 'O limite diário de geração de PDF do Obra360 foi atingido, e isso não é problema só da sua empresa. Tente de novo depois das 21h (horário de Brasília), quando ele renova.'
      using errcode = 'P0429';
  end if;
  -- Linhas de dias anteriores não servem mais: até 500 por chamada.
  delete from app.pdf_render_attempts where id in (
    select a.id from app.pdf_render_attempts a where a.created_at < v_day - interval '1 day' limit 500);
  insert into app.pdf_render_attempts (organization_id, kind, created_by) values (p_org, p_kind, p_actor);
end;
$$;
revoke execute on function app.assert_pdf_daily_quota(uuid, uuid, text) from public, anon, authenticated, service_role;


create or replace function public.prepare_report_pdf(p_actor uuid, p_org uuid, p_project uuid, p_report uuid,
  p_kind text, p_from date, p_to date, p_publish boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.report_snapshots; v_source jsonb; v_token uuid;
begin
  perform app.c03_set_actor(p_actor);
  perform app.c03_assert_manager(p_org, p_project);
  if p_report is null or p_kind is null or p_kind not in ('progress_weekly','progress_monthly','photo')
    or p_from is null or p_to is null or p_publish is null or p_to < p_from
    -- Semanal: até 7 dias; mensal e fotográfico: até 31 (sem CASE no fim da linha: a CLI do Supabase corta ali).
    or p_to - p_from > (case when p_kind = 'progress_weekly' then 6 else 30 end)
    or p_to > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Período ou tipo de relatório inválido' using errcode = '23514';
  end if;
  if not exists (select 1 from public.report_snapshots where id = p_report) then
    -- Cota de relatórios novos por hora (mesmo padrão do RDO): por pessoa e por empresa.
    perform pg_advisory_xact_lock(hashtextextended('report-pdf:org:' || p_org, 0));
    if (select count(*) from public.report_snapshots s
        where s.created_by = p_actor and s.created_at > now() - interval '1 hour') >= 20
      or (select count(*) from public.report_snapshots s
        where s.organization_id = p_org and s.created_at > now() - interval '1 hour') >= 60 then
      raise exception 'Limite de relatórios por hora atingido. Tente mais tarde.' using errcode = 'P0429';
    end if;
    v_source := app.c03_report_source(p_org, p_project, p_kind, p_from, p_to);
    if jsonb_array_length(v_source->'photos') > 60 then
      raise exception 'Período com mais de 60 fotos. Selecione um intervalo menor.' using errcode = '23514';
    end if;
    insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end,
      data, content_hash, publish_to_client, created_by)
    values (p_report, p_org, p_project, p_kind, p_from, p_to, v_source, app.sha256_jsonb(v_source), p_publish, p_actor)
    on conflict (id) do nothing;
  end if;
  select * into r from public.report_snapshots where id = p_report for update;
  if not found or (r.organization_id, r.project_id, r.kind, r.period_start, r.period_end, r.publish_to_client)
    is distinct from (p_org, p_project, p_kind, p_from, p_to, p_publish) then
    raise exception 'Relatório indisponível' using errcode = '42501';
  end if;
  -- Só gerar PDF novo consome espaço: relatório já pronto e leitura não passam pelo teto.
  if r.pdf_sha256 is null and not exists (select 1 from app.report_pdf_leases
      where report_id = r.id and expires_at > clock_timestamp()) then
    perform app.assert_storage_room(p_org, 1, true);
  end if;
  if r.pdf_sha256 is null then
    insert into app.report_pdf_leases as l (report_id, token, expires_at)
    values (r.id, gen_random_uuid(), clock_timestamp() + interval '2 minutes')
    on conflict (report_id) do update set token = excluded.token, expires_at = excluded.expires_at
    where l.expires_at <= clock_timestamp()
    returning token into v_token;
    -- Nova tentativa de gerar (inclusive repetir o mesmo relatório depois de uma falha): gasta a cota diária.
    if v_token is not null then perform app.assert_pdf_daily_quota(p_org, p_actor, 'report'); end if;
  end if;
  return jsonb_build_object('id', r.id, 'createdAt', r.created_at, 'leaseToken', v_token,
    'source', case when v_token is not null then r.data end, 'pdfSha256', r.pdf_sha256);
end;
$$;

create or replace function public.prepare_rdo_pdf(p_actor uuid, p_org uuid, p_project uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  snapshot jsonb;
  source_digest text;
  export app.daily_report_exports;
  can_render boolean := false;
  lease uuid;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform app.assert_rdo_project(p_org, p_project, true);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to < p_from
    or p_to - p_from > 30 then
    raise exception 'Selecione um período de até 31 dias' using errcode = '23514';
  end if;
  -- Cotas por hora, por pessoa DENTRO da empresa (quem atua em duas empresas não é bloqueado numa pela outra) e por
  -- empresa: 120 preparações por pessoa e 600 por empresa, 30 renderizações por pessoa e 120 por empresa, 20
  -- exportações novas por pessoa e 60 por empresa. Leitura sem lock antes de montar a fonte (barata e aproximada);
  -- a contagem definitiva é refeita sob os locks, depois da montagem, junto com o registro da tentativa.
  if app.rdo_pdf_prepare_quota_exceeded(p_org, p_actor) then
    raise exception 'Limite de exportações atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  -- Pré-checagem barata: evita montar a fonte quando os adendos do período já passam do teto.
  if (select count(*) > 200 or coalesce(sum(length(a.text)), 0) > 100000
      from public.daily_report_addenda a join public.daily_reports r
        on r.organization_id = a.organization_id and r.project_id = a.project_id and r.id = a.daily_report_id
      where r.organization_id = p_org and r.project_id = p_project and r.status = 'closed'
        and r.report_date between p_from and p_to) then
    raise exception 'O período tem adendos demais para um único PDF (até 200 adendos e 100 mil caracteres). Selecione um período menor.'
      using errcode = '23514';
  end if;

  -- Uma consulta (um único retrato do banco) congela os RDOs fechados, seus adendos e a identificação da obra. A
  -- identificação vem da prova do RDO de data mais recente no período que tenha nome e código capturados (desempate por
  -- id); período todo legado, ou RDO sem prova, cai no ID da obra.
  with ident as (
    select identity.project_name, identity.project_code
    from public.daily_reports latest left join app.daily_report_closure_proofs identity on identity.daily_report_id = latest.id
    where latest.organization_id = p_org and latest.project_id = p_project and latest.status = 'closed'
      and latest.report_date between p_from and p_to
    order by identity.project_name is null, latest.report_date desc, latest.id desc limit 1)
  select jsonb_build_object('version', 1,
    'project_name', coalesce((select project_name from ident), 'Obra identificada pelo código abaixo'),
    'project_code', coalesce((select project_code from ident), p_project::text), 'from', p_from, 'to', p_to, 'reports', (
      select jsonb_agg(app.rdo_close_payload(r, r.closed_at, r.closed_by) || jsonb_build_object(
        'content_hash', r.content_hash, 'addenda', coalesce((
          select jsonb_agg(jsonb_build_object('text', a.text, 'author_name', a.author_name, 'author_id', a.created_by,
            'created_at', to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
            'content_hash', a.content_hash) order by a.created_at, a.id)
          from public.daily_report_addenda a where a.organization_id = p_org and a.project_id = p_project
            and a.daily_report_id = r.id
        ), '[]'::jsonb)) order by r.report_date, r.id)
      from public.daily_reports r where r.organization_id = p_org and r.project_id = p_project
        and r.status = 'closed' and r.report_date between p_from and p_to
    )) into snapshot;
  if snapshot->'reports' = 'null'::jsonb then
    raise exception 'Nenhum RDO fechado nesse período' using errcode = '23514';
  end if;
  -- O teto vale sobre a fonte congelada: um adendo gravado depois da pré-checagem não o fura.
  if (select count(*) > 200 or coalesce(sum(length(a->>'text')), 0) > 100000
      from jsonb_array_elements(snapshot->'reports') r, jsonb_array_elements(r->'addenda') a) then
    raise exception 'O período tem adendos demais para um único PDF (até 200 adendos e 100 mil caracteres). Selecione um período menor.'
      using errcode = '23514';
  end if;
  if octet_length(snapshot::text) > app.rdo_pdf_max_source_bytes() then
    raise exception 'O período tem conteúdo demais para um único PDF. Selecione um período menor.' using errcode = '23514';
  end if;

  source_digest := app.sha256_jsonb(snapshot);
  -- Lock só agora: a montagem pesada da fonte não segura a empresa inteira. O lock da empresa já serializa todas as
  -- contagens, inclusive as da pessoa (um lock por pessoa seria redundante). Empresas diferentes nunca se encadeiam.
  -- Recusa por cota de geração ou de exportação nova desfaz a transação e não grava tentativa: só preparações
  -- concluídas consomem a cota de preparação. O custo de uma recusa repetida fica limitado pelo teto de 2 MiB da
  -- fonte, pela autenticação da função e pelo corpo de até 1 KiB.
  perform pg_advisory_xact_lock(hashtextextended('rdo-pdf:org:' || p_org, 0));
  if app.rdo_pdf_prepare_quota_exceeded(p_org, p_actor) then
    raise exception 'Limite de exportações atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  -- Cada fonte nova vira um PDF imutável guardado por anos. Reabrir uma fonte já exportada não conta aqui.
  if not exists (select 1 from app.daily_report_exports
      where organization_id = p_org and project_id = p_project and source_hash = source_digest)
    and ((select count(*) from app.daily_report_exports where organization_id = p_org and created_by = p_actor
          and created_at > now() - interval '1 hour') >= 20
      or (select count(*) from app.daily_report_exports where organization_id = p_org and created_at > now() - interval '1 hour') >= 60) then
    raise exception 'Limite de exportações atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  insert into app.daily_report_exports (organization_id, project_id, created_by, source, source_hash)
  values (p_org, p_project, p_actor, snapshot, source_digest) on conflict (organization_id, project_id, source_hash) do nothing;
  select * into strict export from app.daily_report_exports
  where organization_id = p_org and project_id = p_project and source_hash = source_digest for update;
  if export.pdf_sha256 is null then
    insert into app.daily_report_pdf_leases (export_id, expires_at, lease_token)
    values (export.id, clock_timestamp() + interval '2 minutes', pg_catalog.gen_random_uuid())
    on conflict (export_id) do update set expires_at = excluded.expires_at, lease_token = excluded.lease_token
    where daily_report_pdf_leases.expires_at <= clock_timestamp()
    returning lease_token into lease;
    can_render := found;
  end if;
  if can_render and ((select count(*) from app.daily_report_pdf_attempts
        where organization_id = p_org and created_by = p_actor and rendered and created_at > now() - interval '1 hour') >= 30
      or (select count(*) from app.daily_report_pdf_attempts
        where organization_id = p_org and rendered and created_at > now() - interval '1 hour') >= 120) then
    raise exception 'Limite de gerações de PDF atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  if can_render then perform app.assert_pdf_daily_quota(p_org, p_actor, 'rdo'); end if;
  -- Limpeza só no caminho de sucesso (recusas fazem rollback e não gastariam escrita à toa). As cotas olham a última
  -- hora; linhas com mais de 2 h não servem mais. Até 500 por chamada, pelo índice (organization_id, created_at).
  delete from app.daily_report_pdf_attempts where id in (
    select id from app.daily_report_pdf_attempts
    where organization_id = p_org and created_at < now() - interval '2 hours' limit 500);
  insert into app.daily_report_pdf_attempts (organization_id, created_by, rendered) values (p_org, p_actor, can_render);
  perform app.assert_rdo_project(p_org, p_project, true);
  return jsonb_build_object('id', export.id, 'createdAt', export.created_at, 'source',
    case when can_render then export.source end, 'canRender', can_render, 'leaseToken', lease,
    'pdfSha256', export.pdf_sha256);
end;
$$;

-- ---------------------------------------------------------------- 6. tamanho do nome e do código da obra
alter table public.projects add constraint projects_name_length check (char_length(name) <= 200) not valid;
alter table public.projects add constraint projects_code_length check (char_length(code) <= 60) not valid;

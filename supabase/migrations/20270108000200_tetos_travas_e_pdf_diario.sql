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
--    app.pdf_render_attempts; teto por empresa, pela soma das empresas do mesmo dono e global por dia UTC (app.pdf_daily_limits()), P0429 com a hora em que a
--    cota renova (21h de Brasília = 0h UTC).
-- 6. projects.name até 200 caracteres e code até 60 (os mesmos do formulário), NOT VALID: dado antigo não é conferido.
-- 7. Espaço do PDF de RDO: prepare_rdo_pdf (ao gerar de novo, não ao abrir o pronto) e finalize_rdo_pdf conferem o teto;
--    app.storage_used soma as reservas de RDO em andamento; os ZIPs da exportação (bucket org-exports) contam só no total
--    geral de app.assert_storage_room, nunca no teto da empresa nem no da pessoa.
-- 8. Freio de escrita: save_daily_report_draft não regrava (nem audita) linha sem mudança; e um teto de gravações
--    auditadas por pessoa e por empresa por hora (app.audit_write_limits()), num gatilho por comando em audit_logs, com
--    contador em app.write_counters (uma linha por hora, empresa e pessoa; sem linha quente por empresa). Só conta quem usa o app com o papel authenticated (service_role, cron e
--    migrações ficam de fora). Código PT429: o PostgREST responde HTTP 429, e a fila do aparelho espera e tenta de novo.
-- 9. EAP: modelo e duplicação conferem o teto uma vez, depois da trava da obra; o gatilho por comando não reconta a
--    obra a cada item copiado por essas funções.
-- 10. Tamanho de texto (NOT VALID) em clients, projects, documents e document_versions, iguais aos formulários.
-- 11. Reservas abertas ao mesmo tempo: até 3 fotos e 3 PDFs da obra por pessoa (a fila envia uma foto por vez).
-- 12. Cota diária de PDF: a tentativa volta quando o navegador da Cloudflare nem foi usado (release_*_pdf com
--     p_unused, amarrado à reserva e à pessoa, uma vez só).
--
-- Reversão: recriar create_organization (20270105000100), app.assert_storage_room, take_progress_snapshot e
-- prepare_report_pdf (20270107000300) e prepare_rdo_pdf (20261214000200) a partir das migrações anteriores;
-- drop trigger wbs_nodes_max_nodes on public.wbs_nodes; drop function app.wbs_nodes_check_max(),
-- app.assert_pdf_daily_quota(uuid, uuid, text, uuid), app.pdf_daily_limits(), app.storage_owner_limit();
-- drop table app.pdf_render_attempts; alter table public.projects drop constraint projects_name_length,
-- drop constraint projects_code_length. Itens 7 a 11: recriar app.storage_used, finalize_rdo_pdf,
-- save_daily_report_draft, apply_wbs_template, duplicate_wbs_subtree, reserve_project_photo e reserve_project_pdf das
-- migrações anteriores; drop trigger audit_logs_write_limit on public.audit_logs; drop function
-- app.audit_logs_write_limit(), app.audit_write_limits(); drop table app.write_counters; drop constraints *_length
-- das tabelas do item 10. Item 12: drop de release_report_pdf e release_rdo_pdf de 6 argumentos e recriação das de 5
-- (20261223000100, 20261214000200), com os mesmos grants.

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
  -- Os ZIPs da exportação (bucket org-exports, 24 h) contam só aqui, no total geral: no teto da empresa ou da pessoa,
  -- exportar os dados bloquearia as fotos. request_data_export já os soma por conta própria, fora de storage_used.
  v_all := app.storage_used(null, false)
    + (select coalesce(sum(case when o.metadata ->> 'size' ~ '^[0-9]{1,12}$' then (o.metadata ->> 'size')::bigint end), 0)
       from storage.objects o where o.bucket_id = 'org-exports');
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
  -- Modelo e duplicação já conferiram o teto desta obra depois da trava (app.wbs_max_checked).
  if not exists (select 1 from new_rows n
      where n.project_id::text is distinct from current_setting('app.wbs_max_checked', true)) then
    return null;
  end if;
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
  created_by uuid not null references auth.users(id),
  -- Reserva que gastou a tentativa: só ela devolve, uma vez (release_*_pdf com p_unused).
  lease uuid unique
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
create function app.assert_pdf_daily_quota(p_org uuid, p_actor uuid, p_kind text, p_lease uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_limit record;
  v_day timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  select * into v_limit from app.pdf_daily_limits();
  perform pg_advisory_xact_lock(hashtextextended('pdf-daily:global', 0));
  if (select count(*) from app.pdf_render_attempts a where a.organization_id = p_org and a.created_at >= v_day)
      >= v_limit.org_per_day then
    raise exception 'Sua empresa chegou ao limite de % PDFs por dia (relatórios e RDOs somados) do plano gratuito. A cota renova todo dia às 21h (horário de Brasília).',
      v_limit.org_per_day using errcode = 'P0429';
  end if;
  -- Até 3 empresas por pessoa: somadas, elas têm o mesmo teto de uma (senão uma pessoa esgota a cota global).
  if (select count(*) from app.pdf_render_attempts a join public.organizations o on o.id = a.organization_id
      where o.created_by = (select x.created_by from public.organizations x where x.id = p_org) and a.created_at >= v_day)
      >= v_limit.org_per_day then
    raise exception 'As empresas criadas pela mesma pessoa chegaram juntas ao limite de % PDFs por dia (relatórios e RDOs somados) do plano gratuito. A cota renova todo dia às 21h (horário de Brasília).',
      v_limit.org_per_day using errcode = 'P0429';
  end if;
  if (select count(*) from app.pdf_render_attempts a where a.created_at >= v_day) >= v_limit.global_per_day then
    raise exception 'O limite diário de geração de PDF do Obra360 foi atingido, e isso não é problema só da sua empresa. A cota renova todo dia às 21h (horário de Brasília).'
      using errcode = 'P0429';
  end if;
  -- Linhas de dias anteriores não servem mais: até 500 por chamada.
  delete from app.pdf_render_attempts where id in (
    select a.id from app.pdf_render_attempts a where a.created_at < v_day - interval '1 day' limit 500);
  insert into app.pdf_render_attempts (organization_id, kind, created_by, lease) values (p_org, p_kind, p_actor, p_lease);
end;
$$;
revoke execute on function app.assert_pdf_daily_quota(uuid, uuid, text, uuid) from public, anon, authenticated, service_role;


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
    if v_token is not null then perform app.assert_pdf_daily_quota(p_org, p_actor, 'report', v_token); end if;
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
  -- Só gerar PDF novo consome espaço: abrir o PDF já pronto não passa pelo teto.
  if export.pdf_sha256 is null and not exists (select 1 from app.daily_report_pdf_leases
      where export_id = export.id and expires_at > clock_timestamp()) then
    perform app.assert_storage_room(p_org, 1, true);
  end if;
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
  if can_render then perform app.assert_pdf_daily_quota(p_org, p_actor, 'rdo', lease); end if;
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


-- ---------------------------------------------------------------- 7. espaço do PDF de RDO e da exportação
create or replace function app.storage_used(p_org uuid, p_pending boolean)
returns bigint language sql stable security definer set search_path = '' as $$
  select
    (select coalesce(sum(coalesce(a.size_bytes, 0) + coalesce(a.thumb_size_bytes, 0) + coalesce(a.original_size_bytes, 0)), 0)
       from public.attachments a where p_org is null or a.organization_id = p_org)
    + (select coalesce(sum(r.pdf_size_bytes), 0) from public.report_snapshots r
       where r.pdf_sha256 is not null and (p_org is null or r.organization_id = p_org))
    + (select coalesce(sum(f.size_bytes), 0) from app.daily_report_pdf_files f
       where p_org is null or f.organization_id = p_org)
    + case when p_pending then
        (select count(*) from app.project_pdf_uploads u
          where (p_org is null or u.organization_id = p_org) and u.cleanup_claimed_at is null
            and u.created_at > now() - interval '10 minutes'  -- a função não roda mais que isso
            and not exists (select 1 from public.attachments a where a.id = u.id)) * 15728640::bigint
        + (select count(*) from app.project_photo_uploads u
          where (p_org is null or u.organization_id = p_org) and u.upload_lease_until > now()
            and not exists (select 1 from public.attachments a where a.id = u.id)) * 22544384::bigint
        + (select count(*) from app.report_pdf_leases l join public.report_snapshots r on r.id = l.report_id
          where (p_org is null or r.organization_id = p_org) and l.expires_at > clock_timestamp()
            and r.pdf_sha256 is null) * 15728640::bigint
        + (select count(*) from app.daily_report_pdf_leases l join app.daily_report_exports e on e.id = l.export_id
          where (p_org is null or e.organization_id = p_org) and l.expires_at > clock_timestamp()
            and e.pdf_sha256 is null) * 15728640::bigint
      else 0 end
$$;

create or replace function public.finalize_rdo_pdf(p_actor uuid, p_org uuid, p_project uuid, p_export uuid, p_size bigint, p_sha256 text, p_lease uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  export app.daily_report_exports;
  object_path text := 'org/' || p_org || '/project/' || p_project || '/rdo/' || p_export || '/display';
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform app.assert_rdo_project(p_org, p_project, true);
  select * into export from app.daily_report_exports
  where organization_id = p_org and project_id = p_project and id = p_export for update;
  if not found then raise exception 'Exportação indisponível' using errcode = '42501'; end if;
  perform app.assert_rdo_project(p_org, p_project, true);
  if export.pdf_sha256 is not null then
    if (export.pdf_sha256 is distinct from p_sha256) then
      raise exception 'O PDF armazenado diverge da exportação registrada' using errcode = '23514';
    end if;
    return export.pdf_sha256;
  end if;
  -- Só o pedido dono da reserva vigente sela o hash: reserva vencida ou retomada por outro pedido não finaliza.
  if p_lease is null or not exists (select 1 from app.daily_report_pdf_leases
      where export_id = p_export and lease_token = p_lease and expires_at > clock_timestamp()) then
    raise exception 'Reserva de geração do PDF vencida ou de outro pedido' using errcode = '23514';
  end if;
  if p_size is null or p_size not between 5 and 15728640 or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
    or not exists (select 1 from storage.objects where bucket_id = 'org-files' and name = object_path
      and metadata->>'size' = p_size::text and metadata->>'mimetype' = 'application/pdf') then
    raise exception 'PDF indisponível no armazenamento' using errcode = '23514';
  end if;
  perform app.assert_storage_room(p_org, p_size, false);
  insert into app.daily_report_pdf_files (id, organization_id, project_id, size_bytes, sha256, created_by)
  values (p_export, p_org, p_project, p_size, p_sha256, p_actor);
  update app.daily_report_exports set pdf_attachment_id = p_export, pdf_sha256 = p_sha256 where id = p_export;
  delete from app.daily_report_pdf_leases where export_id = p_export;
  perform app.chain_append(p_org, 'daily_report_exports', p_export, p_sha256);
  return p_sha256;
end;
$$;

-- ---------------------------------------------------------------- 8. freio de escrita
create or replace function public.save_daily_report_draft(
  p_org uuid, p_project uuid, p_report uuid, p_date date, p_revision integer,
  p_morning public.daily_report_weather default null, p_afternoon public.daily_report_weather default null,
  p_workable_morning boolean default null, p_workable_afternoon boolean default null, p_workforce jsonb default '[]',
  p_no_activity boolean default false, p_morning_note text default null, p_afternoon_note text default null,
  p_operation uuid default null,
  p_equipment jsonb default null, p_materials_note text default null, p_visits_note text default null,
  p_occurrences_note text default null, p_pending_note text default null, p_next_day_plan text default null,
  p_services jsonb default null, p_photos jsonb default null
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  draft public.daily_reports;
  receipt app.daily_report_draft_operations;
  request_digest text;
  affected int;
begin
  if auth.uid() is null then
    raise exception 'Sem permissão para gravar o RDO' using errcode = '42501';
  end if;
  perform app.assert_rdo_project(p_org, p_project, false);
  if p_workforce is null or jsonb_typeof(p_workforce) <> 'array' then
    raise exception 'Informe o efetivo como uma lista' using errcode = '23514';
  end if;
  if jsonb_array_length(p_workforce) > 200 then
    raise exception 'Informe até 200 linhas de efetivo por RDO' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_workforce) as item(id uuid) group by id having count(*) > 1) then
    raise exception 'Há linhas de efetivo repetidas' using errcode = '23514';
  end if;
  if p_equipment is not null then
    if jsonb_typeof(p_equipment) <> 'array' then
      raise exception 'Informe os equipamentos como uma lista' using errcode = '23514';
    end if;
    if jsonb_array_length(p_equipment) > 200 then
      raise exception 'Informe até 200 linhas de equipamentos por RDO' using errcode = '23514';
    end if;
    if exists (select 1 from jsonb_to_recordset(p_equipment) as item(id uuid) group by id having count(*) > 1) then
      raise exception 'Há linhas de equipamentos repetidas' using errcode = '23514';
    end if;
  end if;

  if p_services is not null then
    if jsonb_typeof(p_services) <> 'array' then
      raise exception 'Informe os serviços como uma lista' using errcode = '23514';
    end if;
    if jsonb_array_length(p_services) > 100 then
      raise exception 'Informe até 100 serviços por RDO' using errcode = '23514';
    end if;
    if exists (select 1 from jsonb_to_recordset(p_services) as item(id uuid, wbs_node_id uuid)
      group by item.wbs_node_id having count(*) > 1 or item.wbs_node_id is null)
      or exists (select 1 from jsonb_to_recordset(p_services) as item(id uuid) group by id having count(*) > 1 or id is null) then
      raise exception 'Há serviços repetidos ou incompletos' using errcode = '23514';
    end if;
    -- Mesma regra do CHECK da coluna, mas aqui a mensagem não repete o texto digitado (o CHECK o copia para o log).
    if exists (select 1 from jsonb_to_recordset(p_services) as item(note text)
      where length(item.note) > 500 or item.note ~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M') then
      raise exception 'A observação do serviço deve ter até 500 caracteres e não pode conter CPF' using errcode = '23514';
    end if;
  end if;
  if p_photos is not null then
    if jsonb_typeof(p_photos) <> 'array' or exists (select 1 from jsonb_array_elements(p_photos) i where jsonb_typeof(i) <> 'string') then
      raise exception 'Informe as fotos como uma lista de identificadores' using errcode = '23514';
    end if;
    begin
      perform i::uuid from jsonb_array_elements_text(p_photos) i;
    exception when invalid_text_representation then
      raise exception 'Identificador de foto inválido' using errcode = '23514';
    end;
    if jsonb_array_length(p_photos) > 100 then
      raise exception 'Informe até 100 fotos por RDO' using errcode = '23514';
    end if;
    if exists (select 1 from jsonb_array_elements_text(p_photos) i group by i::uuid having count(*) > 1) then
      raise exception 'Há fotos repetidas' using errcode = '23514';
    end if;
  end if;

  insert into public.daily_reports (id, organization_id, project_id, report_date)
  values (p_report, p_org, p_project, p_date) on conflict do nothing;
  select * into draft from public.daily_reports r
  where r.organization_id = p_org and r.project_id = p_project and r.report_date = p_date for update;
  if not found then
    raise exception 'Identificador de RDO indisponível' using errcode = '42501';
  end if;
  if draft.id is distinct from p_report then
    raise exception 'Já existe um RDO para esta data. Abra o registro existente.' using errcode = '23505';
  end if;
  perform app.assert_rdo_project(p_org, p_project, false);
  if p_operation is not null then
    -- Sem os campos novos o digest é o mesmo de antes: recibos de envios antigos continuam confirmáveis.
    request_digest := app.sha256_jsonb(jsonb_build_array(p_date, p_revision, p_morning, p_afternoon,
      p_workable_morning, p_workable_afternoon, p_workforce, p_no_activity, p_morning_note, p_afternoon_note)
      || case when p_services is not null or p_photos is not null then jsonb_build_array(p_equipment, p_materials_note,
          p_visits_note, p_occurrences_note, p_pending_note, p_next_day_plan)
        when p_equipment is null and p_materials_note is null and p_visits_note is null
          and p_occurrences_note is null and p_pending_note is null and p_next_day_plan is null then '[]'::jsonb
        else jsonb_build_array(p_equipment, p_materials_note, p_visits_note, p_occurrences_note, p_pending_note, p_next_day_plan) end
      || case when p_services is null and p_photos is null then '[]'::jsonb
        else jsonb_build_array(p_services, p_photos) end);
    select * into receipt from app.daily_report_draft_operations where id = p_operation;
    if found then
      if (receipt.organization_id, receipt.project_id, receipt.daily_report_id, receipt.actor, receipt.request_hash)
        is distinct from (p_org, p_project, p_report, auth.uid(), request_digest) then
        raise exception 'Identificador de envio indisponível' using errcode = '42501';
      end if;
      return receipt.revision;
    end if;
  end if;
  if draft.status = 'closed' then
    raise exception 'RDO fechado. Use um adendo para corrigir.' using errcode = '42501';
  end if;
  if draft.revision is distinct from p_revision then
    raise exception 'O rascunho mudou. Recarregue o RDO antes de salvar.' using errcode = '40001';
  end if;

  insert into public.daily_report_entries (id, organization_id, project_id, daily_report_id, type, role_name, own_or_third, quantity)
  select e.id, p_org, p_project, p_report, 'workforce', trim(e.role_name), e.own_or_third, e.quantity
  from jsonb_to_recordset(p_workforce) as e(id uuid, role_name text, own_or_third public.daily_report_workforce_kind, quantity numeric)
  on conflict (id) do update set role_name = excluded.role_name, own_or_third = excluded.own_or_third, quantity = excluded.quantity
  where daily_report_entries.organization_id = excluded.organization_id
    and daily_report_entries.project_id = excluded.project_id and daily_report_entries.daily_report_id = excluded.daily_report_id
    and daily_report_entries.type = 'workforce'
    -- Linha sem mudança não é regravada (nem auditada).
    and (daily_report_entries.role_name, daily_report_entries.own_or_third, daily_report_entries.quantity)
      is distinct from (excluded.role_name, excluded.own_or_third, excluded.quantity);
  -- Toda linha enviada tem de ser deste RDO (id de outro RDO não é gravado pelo upsert acima).
  if (select count(*) from public.daily_report_entries x join jsonb_to_recordset(p_workforce) as item(id uuid) on item.id = x.id
      where x.organization_id = p_org and x.project_id = p_project and x.daily_report_id = p_report and x.type = 'workforce')
    <> jsonb_array_length(p_workforce) then
    raise exception 'Linha de efetivo indisponível para este RDO' using errcode = '42501';
  end if;

  delete from public.daily_report_entries e
  where e.organization_id = p_org and e.project_id = p_project and e.daily_report_id = p_report and e.type = 'workforce'
    and not exists (select 1 from jsonb_to_recordset(p_workforce) as item(id uuid) where item.id = e.id);

  if p_equipment is not null then
    insert into public.daily_report_entries (id, organization_id, project_id, daily_report_id, type, role_name, own_or_third, quantity)
    select e.id, p_org, p_project, p_report, 'equipment', trim(e.role_name), e.own_or_third, e.quantity
    from jsonb_to_recordset(p_equipment) as e(id uuid, role_name text, own_or_third public.daily_report_workforce_kind, quantity numeric)
    on conflict (id) do update set role_name = excluded.role_name, own_or_third = excluded.own_or_third, quantity = excluded.quantity
    where daily_report_entries.organization_id = excluded.organization_id
      and daily_report_entries.project_id = excluded.project_id and daily_report_entries.daily_report_id = excluded.daily_report_id
      and daily_report_entries.type = 'equipment'
      -- Linha sem mudança não é regravada (nem auditada).
      and (daily_report_entries.role_name, daily_report_entries.own_or_third, daily_report_entries.quantity)
        is distinct from (excluded.role_name, excluded.own_or_third, excluded.quantity);
    -- Toda linha enviada tem de ser deste RDO (id de outro RDO não é gravado pelo upsert acima).
    if (select count(*) from public.daily_report_entries x join jsonb_to_recordset(p_equipment) as item(id uuid) on item.id = x.id
        where x.organization_id = p_org and x.project_id = p_project and x.daily_report_id = p_report and x.type = 'equipment')
      <> jsonb_array_length(p_equipment) then
      raise exception 'Linha de equipamento indisponível para este RDO' using errcode = '42501';
    end if;

    delete from public.daily_report_entries e
    where e.organization_id = p_org and e.project_id = p_project and e.daily_report_id = p_report and e.type = 'equipment'
      and not exists (select 1 from jsonb_to_recordset(p_equipment) as item(id uuid) where item.id = e.id);
  end if;

  if p_services is not null then
    -- Apagar antes de inserir: refazer a linha do mesmo serviço (outro id) não pode bater na unicidade por serviço.
    delete from public.daily_report_services s
    where s.organization_id = p_org and s.project_id = p_project and s.daily_report_id = p_report
      and not exists (select 1 from jsonb_to_recordset(p_services) as item(id uuid) where item.id = s.id);
    insert into public.daily_report_services (id, organization_id, project_id, daily_report_id, wbs_node_id, node_name, note)
    select s.id, p_org, p_project, p_report, s.wbs_node_id, n.name,
      nullif(regexp_replace(s.note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '')
    from jsonb_to_recordset(p_services) as s(id uuid, wbs_node_id uuid, note text)
    join public.wbs_nodes n on n.organization_id = p_org and n.project_id = p_project and n.id = s.wbs_node_id
      -- Só serviço ativo (ele e os grupos acima) entra em linha nova; a linha já gravada continua salvável.
      and ((n.kind = 'service' and app.wbs_chain_active(p_org, p_project, n.path))
        or exists (select 1 from public.daily_report_services e where e.id = s.id and e.daily_report_id = p_report
          and e.wbs_node_id = s.wbs_node_id))
    on conflict (id) do update set note = excluded.note
    where daily_report_services.organization_id = excluded.organization_id
      and daily_report_services.project_id = excluded.project_id
      and daily_report_services.daily_report_id = excluded.daily_report_id
      and daily_report_services.wbs_node_id = excluded.wbs_node_id
      and daily_report_services.note is distinct from excluded.note;
    if (select count(*) from public.daily_report_services x
        join jsonb_to_recordset(p_services) as item(id uuid, wbs_node_id uuid) on item.id = x.id and item.wbs_node_id = x.wbs_node_id
        where x.organization_id = p_org and x.project_id = p_project and x.daily_report_id = p_report)
      <> jsonb_array_length(p_services) then
      raise exception 'Serviço indisponível para este RDO' using errcode = '42501';
    end if;
  end if;

  if p_photos is not null then
    insert into public.daily_report_photos (organization_id, project_id, daily_report_id, attachment_id)
    select p_org, p_project, p_report, i::uuid from jsonb_array_elements_text(p_photos) i
    on conflict (organization_id, project_id, attachment_id) do nothing;
    if (select count(*) from public.daily_report_photos p where p.organization_id = p_org and p.project_id = p_project
      and p.daily_report_id = p_report and p.attachment_id in (select i::uuid from jsonb_array_elements_text(p_photos) i))
      <> jsonb_array_length(p_photos) then
      raise exception 'Foto indisponível para este RDO' using errcode = '42501';
    end if;
    delete from public.daily_report_photos p
    where p.organization_id = p_org and p.project_id = p_project and p.daily_report_id = p_report
      and p.attachment_id not in (select i::uuid from jsonb_array_elements_text(p_photos) i);
  end if;

  update public.daily_reports
  set weather_morning = p_morning, weather_afternoon = p_afternoon,
    workable_morning = p_workable_morning, workable_afternoon = p_workable_afternoon,
    no_activity = p_no_activity,
    morning_note = nullif(regexp_replace(p_morning_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''),
    afternoon_note = nullif(regexp_replace(p_afternoon_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''),
    materials_note = case when p_materials_note is null then materials_note
      else nullif(regexp_replace(p_materials_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '') end,
    visits_note = case when p_visits_note is null then visits_note
      else nullif(regexp_replace(p_visits_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '') end,
    occurrences_note = case when p_occurrences_note is null then occurrences_note
      else nullif(regexp_replace(p_occurrences_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '') end,
    pending_note = case when p_pending_note is null then pending_note
      else nullif(regexp_replace(p_pending_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '') end,
    next_day_plan = case when p_next_day_plan is null then next_day_plan
      else nullif(regexp_replace(p_next_day_plan, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '') end,
    revision = revision + 1
  where id = draft.id returning revision into affected;
  if p_operation is not null then
    begin
      insert into app.daily_report_draft_operations (id, organization_id, project_id, daily_report_id, actor, request_hash, revision)
      values (p_operation, p_org, p_project, p_report, auth.uid(), request_digest, affected);
    exception when unique_violation then
      raise exception 'Identificador de envio indisponível' using errcode = '42501';
    end;
  end if;
  return affected;
end;
$$;

-- Uma linha por hora, empresa e pessoa: cada pessoa só trava a própria linha (duas pessoas da mesma empresa não esperam
-- uma pela outra). O total da empresa é a soma das linhas da hora, lida sem trava: em gravações simultâneas pode passar
-- um pouco do teto. Empresa ou pessoa ausente no registro vira o uuid nulo (00000000-...).
create table app.write_counters (
  hour timestamptz not null,
  org_key uuid not null,
  actor_key uuid not null,
  writes integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (hour, org_key, actor_key)
);
create index write_counters_actor_idx on app.write_counters (hour, actor_key);
alter table app.write_counters enable row level security;
alter table app.write_counters force row level security;
revoke all on app.write_counters from public, anon, authenticated, service_role;

-- Folgado para o uso real: um modelo de EAP de 5.000 itens, RDO cheio salvo muitas vezes e a fila de um dia inteiro
-- sem internet enviada de uma vez cabem com sobra. Conferir o espaço do banco no plano na data.
create function app.audit_write_limits()
returns table (actor_per_hour integer, org_per_hour integer) language sql immutable set search_path = '' as $$
  select 20000, 60000
$$;

create function app.audit_logs_write_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_hour timestamptz := date_trunc('hour', now());
  v_zero constant uuid := '00000000-0000-0000-0000-000000000000';
  v_limit record;
begin
  -- Só quem usa o app (papel authenticated no token). Funções de servidor trocam o token por um sem papel.
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') <> 'authenticated' then
    return null;
  end if;
  select * into v_limit from app.audit_write_limits();
  -- Ordem fixa das chaves: comandos com várias linhas travam sempre na mesma sequência.
  insert into app.write_counters as c (hour, org_key, actor_key, writes)
  select v_hour, coalesce(r.organization_id, v_zero), coalesce(r.actor_id, v_zero), count(*)::int
  from new_rows r group by 2, 3 order by 2, 3
  on conflict (hour, org_key, actor_key) do update set writes = c.writes + excluded.writes, updated_at = now();
  if exists (select 1 from app.write_counters c
      where c.hour = v_hour and c.actor_key <> v_zero
        and c.actor_key in (select r.actor_id from new_rows r)
      group by c.actor_key having sum(c.writes) > v_limit.actor_per_hour)
    or exists (select 1 from app.write_counters c
      where c.hour = v_hour and c.org_key <> v_zero
        and c.org_key in (select r.organization_id from new_rows r)
      group by c.org_key having sum(c.writes) > v_limit.org_per_hour) then
    raise exception 'Muitas gravações em pouco tempo (mais de % por pessoa ou % por empresa em uma hora, no plano gratuito). Tente de novo em alguns minutos; o que está na fila do aparelho é enviado sozinho depois.',
      v_limit.actor_per_hour, v_limit.org_per_hour using errcode = 'PT429';
  end if;
  -- Contadores com mais de 2 dias não servem mais; limpeza ocasional e limitada.
  if random() < 0.01 then
    delete from app.write_counters where ctid in (
      select ctid from app.write_counters where hour < now() - interval '2 days' limit 500);
  end if;
  return null;
end;
$$;
create trigger audit_logs_write_limit after insert on public.audit_logs
  referencing new table as new_rows for each statement execute function app.audit_logs_write_limit();
revoke execute on function app.audit_write_limits(), app.audit_logs_write_limit() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------- 9. teto da EAP depois da trava
create or replace function public.apply_wbs_template(p_project uuid, p_template uuid, p_parent uuid default null)
returns int language plpgsql security definer set search_path = '' as $$
declare
  proj public.projects;
  tpl public.wbs_templates;
  parent public.wbs_nodes;
  base_pos int;
  r record;
  ids jsonb := '{}';
  new_id uuid;
  total int := 0;
begin
  -- Mesma chave do trigger da EAP: aplicações simultâneas na obra não leem a mesma posição base.
  -- A trava vem antes da checagem de papel, para a permissão valer no momento da cópia.
  perform pg_advisory_xact_lock(hashtext(p_project::text));
  select * into proj from public.projects where id = p_project;
  if not found or not app.can_manage_projects(proj.organization_id) then
    raise exception 'Sem permissão para alterar a EAP' using errcode = 'insufficient_privilege';
  end if;
  select * into tpl from public.wbs_templates
  where id = p_template and organization_id = proj.organization_id and archived_at is null
  for share;
  if not found then
    raise exception 'Template não encontrado nesta empresa' using errcode = 'foreign_key_violation';
  end if;
  if not app.project_open_for_wbs(proj.organization_id, proj.id) then
    raise exception 'Obra arquivada ou cancelada não pode ser alterada' using errcode = 'check_violation';
  end if;
  if p_parent is not null then
    select * into parent from public.wbs_nodes
    where id = p_parent and organization_id = proj.organization_id and project_id = proj.id;
    if not found then
      raise exception 'Nó pai não encontrado nesta obra' using errcode = 'foreign_key_violation';
    end if;
    if parent.kind <> 'group' then
      raise exception 'Template só entra na raiz ou dentro de um grupo' using errcode = 'check_violation';
    end if;
    if not app.wbs_chain_active(parent.organization_id, parent.project_id, parent.path) then
      raise exception 'Grupo inativo não recebe itens' using errcode = 'check_violation';
    end if;
  end if;
  -- Revalida o papel depois de todas as travas (obra, template, empresa): quem foi rebaixado durante a espera
  -- não copia nada com os privilégios desta função.
  if not app.can_manage_projects(proj.organization_id) then
    raise exception 'Sem permissão para alterar a EAP' using errcode = 'insufficient_privilege';
  end if;
  -- Teto da EAP conferido uma vez, com a trava da obra já tomada; o gatilho por comando não reconta a cada item.
  if (select count(*) from public.wbs_nodes n where n.organization_id = proj.organization_id and n.project_id = proj.id)
      + (select count(*) from public.wbs_template_nodes t where t.organization_id = tpl.organization_id and t.template_id = tpl.id)
      > app.wbs_max_nodes() then
    raise exception 'A EAP desta obra não pode passar de % itens.', app.wbs_max_nodes() using errcode = 'check_violation';
  end if;
  perform set_config('app.wbs_max_checked', proj.id::text, true);
  select coalesce(max(n.position), 0) into base_pos from public.wbs_nodes n
  where n.organization_id = proj.organization_id and n.project_id = proj.id
    and n.parent_id is not distinct from p_parent;

  for r in
    with recursive t as (
      select n.*, 1 as depth from public.wbs_template_nodes n
      where n.organization_id = tpl.organization_id and n.template_id = tpl.id and n.parent_id is null
      union all
      select c.*, t.depth + 1 from public.wbs_template_nodes c
      join t on c.organization_id = t.organization_id and c.template_id = t.template_id and c.parent_id = t.id
    )
    -- Ordem relativa entre irmãos (1, 2, 3...): posição zero ou negativa no template não intercala com a obra.
    select t.*, row_number() over (partition by t.parent_id order by t.position, t.id)::int as seq
    from t order by depth, position, id
  loop
    new_id := app.uuid_v7();
    ids := ids || jsonb_build_object(r.id::text, new_id);
    insert into public.wbs_nodes (id, organization_id, project_id, parent_id, kind, position, name, description,
      weight, measurement_method, unit, requires_inspection, is_hidden_work)
    values (new_id, proj.organization_id, proj.id,
      case when r.parent_id is null then p_parent else (ids ->> r.parent_id::text)::uuid end,
      r.kind, case when r.parent_id is null then base_pos + r.seq else r.seq end,
      r.name, r.description, r.default_weight,
      case when r.kind = 'service' then 'percent'::public.measurement_method end,
      r.unit, r.requires_inspection, r.is_hidden_work);
    total := total + 1;
  end loop;
  if total = 0 then
    raise exception 'Template sem itens' using errcode = 'check_violation';
  end if;
  perform set_config('app.wbs_max_checked', '', true);
  return total;
end;
$$;

create or replace function public.duplicate_wbs_subtree(p_node uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  root public.wbs_nodes;
  r record;
  ids jsonb := '{}';
  new_id uuid;
begin
  select * into root from public.wbs_nodes where id = p_node;
  if not found or not app.can_manage_projects(root.organization_id) then
    raise exception 'Sem permissão para alterar a EAP' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(root.organization_id, root.project_id) then
    raise exception 'Obra arquivada ou cancelada não pode ser alterada' using errcode = 'check_violation';
  end if;
  -- Mesma trava do gatilho da EAP: a contagem vê o que outra cópia simultânea gravou.
  perform pg_advisory_xact_lock(hashtext(root.project_id::text));
  -- Depois da espera: relê o item (caminho e posição atuais) e refaz as checagens de papel e de obra.
  select * into root from public.wbs_nodes where id = p_node and project_id = root.project_id;
  if not found or not app.can_manage_projects(root.organization_id) then
    raise exception 'Sem permissão para alterar a EAP' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(root.organization_id, root.project_id) then
    raise exception 'Obra arquivada ou cancelada não pode ser alterada' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.wbs_nodes n
        where n.organization_id = root.organization_id and n.project_id = root.project_id)
      + (select count(*) from public.wbs_nodes n
        where n.organization_id = root.organization_id and n.project_id = root.project_id
          and n.path operator(extensions.<@) root.path) > app.wbs_max_nodes() then
    raise exception 'A EAP desta obra não pode passar de % itens.', app.wbs_max_nodes() using errcode = 'check_violation';
  end if;
  perform set_config('app.wbs_max_checked', root.project_id::text, true);
  update public.wbs_nodes set position = position + 1
  where organization_id = root.organization_id and project_id = root.project_id
    and parent_id is not distinct from root.parent_id and position > root.position;
  for r in
    select n.* from public.wbs_nodes n
    where n.organization_id = root.organization_id and n.project_id = root.project_id
      and n.path operator(extensions.<@) root.path
    order by extensions.nlevel(n.path), n.position
  loop
    new_id := app.uuid_v7();
    ids := ids || jsonb_build_object(r.id::text, new_id);
    insert into public.wbs_nodes (id, organization_id, project_id, parent_id, kind, position, name, description,
      weight, active, measurement_method, unit, planned_qty, requires_inspection, is_hidden_work, visible_to_client,
      responsible_id, planned_start, planned_end, priority)
    values (new_id, r.organization_id, r.project_id,
      case when r.id = root.id then r.parent_id else (ids ->> r.parent_id::text)::uuid end,
      r.kind, case when r.id = root.id then r.position + 1 else r.position end,
      case when r.id = root.id then left(r.name || ' (cópia)', 200) else r.name end,
      r.description, r.weight, r.active, r.measurement_method, r.unit, r.planned_qty, r.requires_inspection,
      r.is_hidden_work, r.visible_to_client, r.responsible_id, r.planned_start, r.planned_end, r.priority);
  end loop;
  perform set_config('app.wbs_max_checked', '', true);
  return (ids ->> root.id::text)::uuid;
end;
$$;

-- ---------------------------------------------------------------- 10. tamanho de texto (NOT VALID: dado antigo fica)
alter table public.clients add constraint clients_name_length check (char_length(name) <= 200) not valid;
alter table public.clients add constraint clients_email_length check (char_length(email) <= 254) not valid;
alter table public.clients add constraint clients_phone_length check (char_length(phone) <= 40) not valid;
alter table public.clients add constraint clients_notes_length check (char_length(notes) <= 2000) not valid;
alter table public.clients add constraint clients_address_length check (char_length(address::text) <= 4000) not valid;
alter table public.projects add constraint projects_description_length check (char_length(description) <= 5000) not valid;
alter table public.projects add constraint projects_address_length check (char_length(address::text) <= 4000) not valid;
alter table public.documents add constraint documents_title_length check (char_length(title) <= 240) not valid;
alter table public.document_versions add constraint document_versions_notes_length check (char_length(notes) <= 2000) not valid;

-- ---------------------------------------------------------------- 11. reservas abertas por pessoa
create or replace function public.reserve_project_photo(p_actor uuid, p_org uuid, p_project uuid, p_attachment uuid,
  p_lease uuid default null)
returns text language plpgsql security definer set search_path = '' as $$
declare existing app.project_photo_uploads;
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  -- Permissão antes de olhar o id: só quem pode enviar nesta obra chega às respostas abaixo.
  if not app.can_update_project_services(p_org, p_project)
    or not exists (select 1 from public.organizations o where o.id = p_org and o.suspended_at is null
      and o.archived_at is null) then
    raise exception 'Obra indisponível para envio' using errcode = '42501';
  end if;
  if exists (select 1 from public.attachments a where a.id = p_attachment) then
    if exists (select 1 from public.attachments a where a.id = p_attachment and a.organization_id = p_org
        and a.project_id = p_project and a.created_by = p_actor and a.kind::text = 'photo') then
      return 'done';
    end if;
    raise exception 'Identificador de envio inválido: gere um novo envio' using errcode = 'unique_violation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('project-photo:org:' || p_org, 0));
  perform pg_advisory_xact_lock(hashtextextended('project-photo:actor:' || p_actor, 0));
  perform 1 from public.organizations where id = p_org and suspended_at is null and archived_at is null for share;
  if not found then raise exception 'Obra indisponível para envio' using errcode = '42501'; end if;
  if not app.project_open_for_wbs(p_org, p_project) then
    raise exception 'Obra arquivada ou cancelada não recebe fotos' using errcode = '23514';
  end if;
  -- for update: a limpeza (skip locked) não reclama a linha enquanto esta reserva decide.
  select * into existing from app.project_photo_uploads where id = p_attachment for update;
  if found then
    if existing.organization_id <> p_org or existing.project_id <> p_project or existing.created_by <> p_actor then
      raise exception 'Identificador de envio inválido: gere um novo envio' using errcode = 'unique_violation';
    end if;
    -- Limpeza em andamento (reclamada há menos de 15 min): resposta transitória (503 na função); a foto fica na
    -- fila do aparelho em vez de ser recusada.
    if existing.cleanup_claimed_at > now() - interval '15 minutes' then
      raise exception 'Envio antigo em limpeza. Tente de novo mais tarde.' using errcode = '55P03';
    end if;
    if existing.upload_lease_until > clock_timestamp() then
      raise exception 'Envio desta foto em andamento' using errcode = '55P03';
    end if;
  end if;
  -- Campo: até 300 tentativas/hora por pessoa e 1.500 por empresa (fila offline descarrega em rajada). Retomar a
  -- mesma reserva também conta, para que repetir o mesmo id não escape da cota.
  -- Cada reserva aberta conta o pior caso no espaço: até 3 ao mesmo tempo por pessoa (a fila envia uma por vez).
  if (select count(*) from app.project_photo_uploads u where u.created_by = p_actor and u.id <> p_attachment
        and u.upload_lease_until > clock_timestamp() and not exists (select 1 from public.attachments a where a.id = u.id)) >= 3 then
    raise exception 'Limite de envios atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  perform app.assert_storage_room(p_org, 1, true);
  if (select coalesce(sum(u.attempts), 0) from app.project_photo_uploads u
        where u.created_by = p_actor and u.last_attempt_at > now() - interval '1 hour') >= 300
    or (select coalesce(sum(u.attempts), 0) from app.project_photo_uploads u
        where u.organization_id = p_org and u.last_attempt_at > now() - interval '1 hour') >= 1500 then
    raise exception 'Limite de envios atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  if existing.id is not null then
    -- Reserva antiga (mais de 7 dias, ou reclamada por uma limpeza que não terminou) é reciclada: o envio sobe de
    -- novo nos mesmos caminhos (upsert) e não depende de a limpeza estar agendada. O contador da cota recomeça
    -- quando a última tentativa tem mais de 1 hora (a soma vale por hora).
    update app.project_photo_uploads set upload_lease_until = clock_timestamp() + interval '10 minutes',
      upload_lease_token = p_lease,
      attempts = case when last_attempt_at < now() - interval '1 hour' then 1 else attempts + 1 end,
      last_attempt_at = now(),
      created_at = case when cleanup_claimed_at is not null or created_at < clock_timestamp() - interval '7 days'
        then now() else created_at end,
      cleanup_claimed_at = null
    where id = p_attachment;
    return 'reserved';
  end if;
  insert into app.project_photo_uploads (id, organization_id, project_id, created_by, upload_lease_until, upload_lease_token)
    values (p_attachment, p_org, p_project, p_actor, clock_timestamp() + interval '10 minutes', p_lease);
  return 'reserved';
end;
$$;

create or replace function public.reserve_project_pdf(p_actor uuid, p_org uuid, p_project uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare reserved uuid;
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  if not app.can_manage_projects(p_org) or not exists (
    select 1 from public.projects where organization_id = p_org and id = p_project
  ) then
    raise exception 'Obra indisponível para envio' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('project-pdf:org:' || p_org, 0));
  perform pg_advisory_xact_lock(hashtextextended('project-pdf:actor:' || p_actor, 0));
  -- Serializa a reserva com a suspensão da empresa e o arquivamento.
  perform 1 from public.organizations where id = p_org and suspended_at is null for share;
  if not found then raise exception 'Obra indisponível para envio' using errcode = '42501'; end if;
  perform 1 from public.organizations where id = p_org and archived_at is null;
  if not found then raise exception 'Organização arquivada' using errcode = '23514'; end if;
  perform 1 from public.projects where organization_id = p_org and id = p_project
    and archived_at is null and status <> 'archived' for share;
  if not found then raise exception 'Obra arquivada' using errcode = '23514'; end if;
  if not app.can_manage_projects(p_org) then
    raise exception 'Obra indisponível para envio' using errcode = '42501';
  end if;
  if (select count(*) from app.project_pdf_uploads u where u.created_by = p_actor and u.cleanup_claimed_at is null
        and u.created_at > now() - interval '10 minutes' and not exists (select 1 from public.attachments a where a.id = u.id)) >= 3 then
    raise exception 'Limite de envios atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  perform app.assert_storage_room(p_org, 1, true);
  if (select count(*) from app.project_pdf_uploads where created_by = p_actor and created_at > now() - interval '1 hour') >= 60
    or (select count(*) from app.project_pdf_uploads where organization_id = p_org and created_at > now() - interval '1 hour') >= 180 then
    raise exception 'Limite de envios atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  insert into app.project_pdf_uploads (organization_id, project_id, created_by)
    values (p_org, p_project, p_actor) returning id into reserved;
  return reserved;
end;
$$;

-- ---------------------------------------------------------------- 12. devolução da tentativa de PDF
-- A função de PDF solta a reserva quando falha. Se o navegador da Cloudflare nem chegou a ser usado (serviço não
-- configurado, conteúdo grande demais, recusa pelo limite do próprio serviço, queda antes da chamada), ela pede
-- p_unused: a tentativa amarrada a esta reserva e a esta pessoa volta para a cota. Se o navegador abriu, conta.
drop function public.release_report_pdf(uuid, uuid, uuid, uuid, uuid);
create function public.release_report_pdf(p_actor uuid, p_org uuid, p_project uuid, p_report uuid, p_lease uuid,
  p_unused boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform app.c03_set_actor(p_actor);
  perform app.c03_assert_manager(p_org, p_project);
  perform 1 from public.report_snapshots where id = p_report and organization_id = p_org
    and project_id = p_project and pdf_sha256 is null for update;
  if not found then return false; end if;
  delete from app.report_pdf_leases where report_id = p_report and token = p_lease;
  if not found then return false; end if;
  if coalesce(p_unused, false) then
    delete from app.pdf_render_attempts
    where lease = p_lease and organization_id = p_org and created_by = p_actor and kind = 'report';
  end if;
  return true;
end;
$$;
revoke execute on function public.release_report_pdf(uuid, uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.release_report_pdf(uuid, uuid, uuid, uuid, uuid, boolean) to service_role;

drop function public.release_rdo_pdf(uuid, uuid, uuid, uuid, uuid);
create function public.release_rdo_pdf(p_actor uuid, p_org uuid, p_project uuid, p_export uuid, p_lease uuid,
  p_unused boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  export app.daily_report_exports;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform app.assert_rdo_project(p_org, p_project, true);
  select * into export from app.daily_report_exports
  where organization_id = p_org and project_id = p_project and id = p_export for update;
  if not found then raise exception 'Exportação indisponível' using errcode = '42501'; end if;
  perform app.assert_rdo_project(p_org, p_project, true);
  if export.pdf_sha256 is not null then
    return false;
  end if;
  delete from app.daily_report_pdf_leases where export_id = p_export and lease_token = p_lease;
  if not found then return false; end if;
  if coalesce(p_unused, false) then
    delete from app.pdf_render_attempts
    where lease = p_lease and organization_id = p_org and created_by = p_actor and kind = 'rdo';
  end if;
  return true;
end;
$$;
revoke execute on function public.release_rdo_pdf(uuid, uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.release_rdo_pdf(uuid, uuid, uuid, uuid, uuid, boolean) to service_role;

-- Constantes e função de gatilho novas: ninguém chama direto.
revoke execute on function app.storage_owner_limit(), app.pdf_daily_limits(), app.wbs_nodes_check_max()
  from public, anon, authenticated, service_role;

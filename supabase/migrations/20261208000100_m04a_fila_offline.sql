-- Módulo 4a — fila offline (US-12). ADR-0003.
-- A fila do aparelho reenvia a mesma operação até receber resposta. Progresso já é idempotente
-- (update_service_progress com p_client_entry_id). Aqui a mudança de status passa a ser também:
-- - status_history ganha client_op_id (uuid v7 gerado no aparelho), único por empresa e campo;
-- - change_service_status recebe p_client_op_id; reenvio do mesmo envio (mesmo usuário, serviço e destino)
--   não aplica de novo; identificador já usado em outro registro é recusado pelo índice único, com mensagem
--   genérica (sem revelar se o identificador existe em outra obra).
-- - O reenvio é reconhecido antes das checagens de obra aberta e item ativo: o envio já foi aplicado, e
--   arquivar a obra depois não pode transformar a confirmação em erro na fila do aparelho.
-- - Reenvios concorrentes: serializados pelo "for update" do nó; ids repetidos em nós diferentes, pelo índice.
-- - update_service_progress (G-03 do PR #5) segue a mesma regra: sem consulta prévia ao identificador; o índice
--   único de progress_entries recusa id repetido, com a mesma mensagem genérica, depois das checagens de obra.
--
-- Reversão (base vazia ou cópia descartável):
--   drop function public.change_service_status(uuid, public.service_op_status, text, uuid);
--   recriar public.update_service_progress como em 20261206000100_m03_eap_progresso.sql (create or replace);
--   recriar public.change_service_status(uuid, public.service_op_status, text) e
--   app.wbs_nodes_status_history() como em 20261206000100_m03_eap_progresso.sql, com
--   revoke execute ... from public, anon e grant execute ... to authenticated na função de 3 argumentos;
--   atenção: apagar client_op_id faz envios ainda pendentes nos aparelhos serem aplicados de novo.
--   drop index public.status_history_client_op_idx;
--   alter table public.status_history drop column client_op_id;

alter table public.status_history add column client_op_id uuid;
create unique index status_history_client_op_idx on public.status_history (organization_id, client_op_id, field)
  where client_op_id is not null;

create or replace function app.wbs_nodes_status_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  why text := nullif(current_setting('app.status_reason', true), '');
  op uuid := nullif(current_setting('app.status_op', true), '')::uuid;
begin
  if new.op_status is distinct from old.op_status and new.op_status is not null then
    insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by, client_op_id)
    values (new.organization_id, new.project_id, 'wbs_node', new.id, 'op_status', old.op_status::text, new.op_status::text, why, auth.uid(), op);
  end if;
  if new.quality_status is distinct from old.quality_status and new.quality_status is not null then
    insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by, client_op_id)
    values (new.organization_id, new.project_id, 'wbs_node', new.id, 'quality_status', old.quality_status::text, new.quality_status::text, why, auth.uid(), op);
  end if;
  if new.requires_inspection is distinct from old.requires_inspection and new.requires_inspection is not null then
    insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by, client_op_id)
    values (new.organization_id, new.project_id, 'wbs_node', new.id, 'requires_inspection', old.requires_inspection::text, new.requires_inspection::text, why, auth.uid(), op);
  end if;
  return null;
end;
$$;

drop function public.change_service_status(uuid, public.service_op_status, text);

create function public.change_service_status(p_node uuid, p_to public.service_op_status, p_reason text default null,
  p_client_op_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
  manager boolean;
  updater boolean;
  needs_manager boolean;
  needs_reason boolean := false;
  why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into n from public.wbs_nodes where id = p_node for update;
  if not found or not app.can_read_project_internal(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;

  -- Reenvio da fila offline: o mesmo envio não é aplicado duas vezes.
  if p_client_op_id is not null then
    if exists (select 1 from public.status_history h
      where h.organization_id = n.organization_id and h.client_op_id = p_client_op_id
        and h.entity = 'wbs_node' and h.entity_id = n.id and h.created_by = auth.uid()
        and h.field = 'op_status' and h.to_value = p_to::text) then
      return;
    end if;
  end if;
  if n.kind <> 'service' then
    raise exception 'Grupo não tem status de execução' using errcode = 'check_violation';
  end if;
  if not app.wbs_chain_active(n.organization_id, n.project_id, n.path) then
    raise exception 'Serviço inativo, ou dentro de grupo inativo, não muda de status' using errcode = 'check_violation';
  end if;
  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe atualização' using errcode = 'check_violation';
  end if;
  manager := app.can_manage_projects(n.organization_id);
  updater := app.can_update_project_services(n.organization_id, n.project_id);

  if (n.op_status, p_to) in (('not_started', 'in_progress'), ('in_progress', 'finished')) then
    needs_manager := false;
  elsif n.op_status in ('not_started', 'in_progress', 'suspended') and p_to in ('suspended', 'cancelled', 'not_applicable')
      and n.op_status <> p_to then
    needs_manager := true; needs_reason := true;
  elsif (n.op_status, p_to) = ('suspended', 'in_progress') then
    needs_manager := true;
  elsif (n.op_status, p_to) = ('finished', 'in_progress') then
    needs_manager := true; needs_reason := true;
  -- Desfazer N/A ou cancelado (decisão de 02/12/2026): volta ao estado coerente com o executado.
  elsif n.op_status in ('cancelled', 'not_applicable')
      and p_to = (case when n.percent > 0 then 'in_progress' else 'not_started' end)::public.service_op_status then
    needs_manager := true; needs_reason := true;
  else
    raise exception 'Transição de status inválida: % → %', n.op_status, p_to using errcode = 'check_violation';
  end if;

  if (needs_manager and not manager) or (not needs_manager and not updater) then
    raise exception 'Seu papel não permite esta mudança de status' using errcode = 'insufficient_privilege';
  end if;
  if needs_reason and why is null then
    raise exception 'Escreva a justificativa desta mudança de status' using errcode = 'check_violation';
  end if;

  -- Por quantidade, concluir exige a quantidade final lançada (ou o planejado ajustado com justificativa).
  if p_to = 'finished' and n.measurement_method = 'quantity' and n.executed_qty < n.planned_qty then
    raise exception 'Lance a quantidade executada final antes de concluir. Se o escopo diminuiu, ajuste o planejado com justificativa.'
      using errcode = 'check_violation';
  end if;
  -- Concluir ajusta o percentual a 100%, com registro no histórico de progresso.
  if p_to = 'finished' and n.percent < 100 then
    insert into public.progress_entries (organization_id, project_id, wbs_node_id, percent_before, percent_after,
      executed_qty_before, executed_qty_after, justification, source)
    values (n.organization_id, n.project_id, n.id, n.percent, 100, n.executed_qty, n.executed_qty,
      'Ajuste automático ao concluir o serviço', case when manager then 'admin' else 'field' end::public.progress_source);
  end if;

  -- set_config dentro do bloco: se o índice recusar o id, o rollback do bloco desfaz também os valores.
  begin
    perform set_config('app.status_reason', coalesce(why, ''), true);
    perform set_config('app.status_op', coalesce(p_client_op_id::text, ''), true);
    update public.wbs_nodes
    set op_status = p_to,
        percent = case when p_to = 'finished' then 100 else percent end,
        quality_status = case
          when p_to = 'finished' and requires_inspection and quality_status = 'not_applicable'
            then 'awaiting_inspection'::public.service_quality_status
          -- Reabrir invalida a inspeção anterior: ao concluir de novo, volta a aguardar inspeção.
          when n.op_status = 'finished' and p_to = 'in_progress' and requires_inspection
            then 'not_applicable'::public.service_quality_status
          else quality_status end,
        actual_start = case when p_to = 'in_progress' then coalesce(actual_start, app.wbs_today()) else actual_start end,
        actual_end = case when p_to = 'finished' then app.wbs_today()
          when p_to = 'in_progress' then null else actual_end end
    where id = n.id;
  exception when unique_violation then
    raise exception 'Identificador de envio inválido: gere um novo envio' using errcode = 'unique_violation';
  end;
  perform set_config('app.status_reason', '', true);
  perform set_config('app.status_op', '', true);
end;
$$;

revoke execute on function public.change_service_status(uuid, public.service_op_status, text, uuid) from public, anon;
grant execute on function public.change_service_status(uuid, public.service_op_status, text, uuid) to authenticated;

-- Progresso: mesmo tratamento de identificador de envio que change_service_status (sem oráculo entre obras).
create or replace function public.update_service_progress(
  p_node uuid, p_percent numeric default null, p_executed_qty numeric default null,
  p_justification text default null, p_source public.progress_source default 'field',
  p_client_created_at timestamptz default null, p_client_entry_id uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
  entry uuid;
  new_percent numeric;
  new_qty numeric;
  reduction boolean;
begin
  select * into n from public.wbs_nodes where id = p_node for update;
  if not found or not app.can_update_project_services(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para atualizar este serviço' using errcode = 'insufficient_privilege';
  end if;

  -- Reenvio da fila offline: a mesma entrada (mesmo usuário e serviço) não é aplicada duas vezes.
  if p_client_entry_id is not null then
    select e.id into entry from public.progress_entries e
    where e.organization_id = n.organization_id and e.client_entry_id = p_client_entry_id
      and e.wbs_node_id = n.id and e.created_by = auth.uid();
    if found then return entry; end if;
  end if;
  if p_source = 'admin' and not app.can_manage_projects(n.organization_id) then
    raise exception 'Origem "admin" é reservada a admin e engenheiro' using errcode = 'insufficient_privilege';
  end if;

  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe atualização' using errcode = 'check_violation';
  end if;
  if n.kind <> 'service' then
    raise exception 'Só serviços recebem execução; o progresso do grupo é calculado' using errcode = 'check_violation';
  end if;
  if not app.wbs_chain_active(n.organization_id, n.project_id, n.path) then
    raise exception 'Serviço inativo, ou dentro de grupo inativo, não recebe atualização' using errcode = 'check_violation';
  end if;
  if n.op_status not in ('not_started', 'in_progress') then
    raise exception 'Serviço com status % não recebe atualização de progresso', n.op_status using errcode = 'check_violation';
  end if;

  if n.measurement_method = 'quantity' then
    if p_executed_qty is null or p_executed_qty < 0 or p_executed_qty >= 'Infinity' or p_executed_qty = 'NaN' then
      raise exception 'Informe a quantidade executada (zero ou mais)' using errcode = 'invalid_parameter_value';
    end if;
    new_qty := p_executed_qty;
    new_percent := least(p_executed_qty / n.planned_qty * 100, 100);
    reduction := new_qty < n.executed_qty;
  else
    if p_percent is null or p_percent < 0 or p_percent > 100 or p_percent = 'NaN' then
      raise exception 'O percentual precisa estar entre 0 e 100' using errcode = 'invalid_parameter_value';
    end if;
    new_percent := p_percent;
    reduction := p_percent < n.percent;
  end if;
  if reduction and length(trim(coalesce(p_justification, ''))) = 0 then
    raise exception 'Para reduzir o progresso, escreva a justificativa.' using errcode = 'check_violation';
  end if;

  begin
    insert into public.progress_entries (organization_id, project_id, wbs_node_id, percent_before, percent_after,
      executed_qty_before, executed_qty_after, justification, source, client_created_at, client_entry_id)
    values (n.organization_id, n.project_id, n.id, n.percent, new_percent,
      n.executed_qty, new_qty, nullif(trim(p_justification), ''), p_source, p_client_created_at, p_client_entry_id)
    returning id into entry;
  exception when unique_violation then
    raise exception 'Identificador de envio inválido: gere um novo envio' using errcode = 'unique_violation';
  end;

  perform set_config('app.status_reason', 'Início automático ao registrar progresso', true);
  update public.wbs_nodes
  set percent = new_percent,
      executed_qty = case when n.measurement_method = 'quantity' then new_qty else executed_qty end,
      op_status = case when n.op_status = 'not_started' and new_percent > 0 then 'in_progress'::public.service_op_status else op_status end,
      actual_start = case when n.op_status = 'not_started' and new_percent > 0 then coalesce(actual_start, app.wbs_today()) else actual_start end
  where id = n.id;
  perform set_config('app.status_reason', '', true);
  return entry;
end;
$$;

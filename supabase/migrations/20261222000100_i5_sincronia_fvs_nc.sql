-- I5 — Sincronia FVS ↔ serviço ↔ NC.
-- Hoje o pedido de reinspeção do serviço e a resolução da NC de FVS são passos manuais separados, e a equipe
-- precisa lembrar de mover a NC. Esta migração liga os dois:
--   1. change_quality_status('awaiting_reinspection'): NC de origem FVS do serviço em 'correcting' vai para
--      'awaiting_reinspection' na mesma transação, exigindo ação corretiva preenchida.
--   1b. change_quality_status('in_correction'): NC de FVS do serviço em 'open'/'analysis' vai para 'correcting'
--       (open passa por analysis, pois a máquina da NC não tem open -> correcting). Pedir reinspeção com NC fvs
--       ainda em open/analysis é recusado.
--   2. conclude_inspection('approved'): NC de origem FVS do serviço em 'awaiting_reinspection', gerada por tentativa
--      anterior e com ação corretiva, vai para 'resolved'.
-- Reprovação na reinspeção não muda nada: a decisão continua sendo do RT. NC em open/analysis não é tocada (a
-- aprovação segue bloqueada pela regra existente). Assinaturas, security definer, search_path e grants preservados.
-- Reversão: recriar as duas funções com o corpo de 20261211000100_m07a_fvs_nc.sql (create or replace). NCs já movidas
-- permanecem no novo status (o histórico registra a origem da mudança).

create or replace function public.conclude_inspection(p_inspection uuid, p_result public.inspection_status, p_reason text default null,
  p_severity public.nc_severity default 'medium')
returns text language plpgsql security definer set search_path = '' as $$
declare
  ins public.inspections;
  n public.wbs_nodes;
  stamp timestamptz;
  digest text;
  failed text;
  fnc public.nonconformities;
  why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into ins from public.inspections where id = p_inspection;
  if not found or ins.created_by is distinct from auth.uid() or not app.can_validate_quality(ins.organization_id)
     or not app.can_read_project_internal(ins.organization_id, ins.project_id) then
    raise exception 'Sem permissão para concluir esta FVS' using errcode = 'insufficient_privilege';
  end if;
  -- Mesma ordem de travas do início: serviço, depois FVS.
  select * into n from public.wbs_nodes where id = ins.wbs_node_id for update;
  select * into ins from public.inspections where id = p_inspection for update;
  if not app.can_validate_quality(ins.organization_id) then
    raise exception 'Sem permissão para concluir esta FVS' using errcode = 'insufficient_privilege';
  end if;
  if ins.status <> 'draft' then
    if ins.status = p_result then return ins.content_hash; end if;
    raise exception 'FVS já concluída' using errcode = 'check_violation';
  end if;
  if not app.project_open_for_wbs(ins.organization_id, ins.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe inspeção' using errcode = 'check_violation';
  end if;
  if not app.wbs_chain_active(n.organization_id, n.project_id, n.path) or not n.requires_inspection
     or n.op_status <> 'finished' or n.quality_status not in ('awaiting_inspection', 'awaiting_reinspection')
     or app.inspection_stale(ins) then
    raise exception 'O serviço foi reaberto ou alterado depois do início desta FVS. Descarte-a e inicie outra.'
      using errcode = 'check_violation';
  end if;
  if p_result not in ('approved', 'rejected') then
    raise exception 'Resultado deve ser aprovado ou reprovado' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from public.inspection_template_items it
             left join public.inspection_answers a on a.inspection_id = ins.id and a.item_id = it.id
             where it.version_id = ins.template_version_id and it.required and a.id is null) then
    raise exception 'Responda todos os itens obrigatórios' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id
             and a.answer = 'not_applicable' and a.justification is null) then
    raise exception 'Item "não se aplica" exige justificativa' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id
             and a.answer = 'non_conforming' and a.justification is null) then
    raise exception 'Descreva o problema de cada item não conforme' using errcode = 'check_violation';
  end if;
  if p_result = 'approved' then
    if exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id and a.answer = 'non_conforming') then
      raise exception 'Há item não conforme: reprove a FVS' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id and a.answer = 'conforming') then
      raise exception 'Nenhum item foi verificado como conforme: não é possível aprovar' using errcode = 'check_violation';
    end if;
    -- NC aberta por FVS anterior deste serviço precisa ter a correção concluída (em reinspeção ou adiante).
    if exists (select 1 from public.nonconformities nc where nc.organization_id = n.organization_id
               and nc.wbs_node_id = n.id and nc.origin = 'fvs' and nc.status in ('open', 'analysis', 'correcting')) then
      raise exception 'Há NC deste serviço ainda em aberto ou em correção. Leve-a para reinspeção antes de aprovar.'
        using errcode = 'check_violation';
    end if;
  end if;
  if p_result = 'rejected' and why is null then
    raise exception 'Escreva o motivo da reprovação' using errcode = 'check_violation';
  end if;
  -- Papel conferido de novo depois das travas.
  if not app.can_validate_quality(ins.organization_id) then
    raise exception 'Sem permissão para concluir esta FVS' using errcode = 'insufficient_privilege';
  end if;

  digest := app.close_inspection(ins.id, p_result, why);

  perform set_config('app.status_reason', coalesce(why, 'FVS aprovada'), true);
  update public.wbs_nodes
  set quality_status = case when p_result = 'approved' then 'approved' else 'rejected' end::public.service_quality_status
  where id = n.id;
  perform set_config('app.status_reason', '', true);

  if p_result = 'rejected' then
    select string_agg('- ' || it.text || ': ' || a.justification, E'\n' order by it.position) into failed
    from public.inspection_answers a join public.inspection_template_items it on it.id = a.item_id
    where a.inspection_id = ins.id and a.answer = 'non_conforming';
    insert into public.nonconformities (organization_id, project_id, wbs_node_id, inspection_id, origin, title,
      description, severity)
    values (ins.organization_id, ins.project_id, n.id, ins.id, 'fvs', left('Reprovação na FVS: ' || n.name, 200),
      left(why || coalesce(E'\n\nItens não conformes:\n' || failed, ''), 4000), coalesce(p_severity, 'medium'));
  end if;

  -- Reinspeção aprovada: NC de FVS do serviço, aguardando reinspeção, de tentativa anterior e com ação corretiva,
  -- é resolvida aqui (mesma transação, ordem de travas serviço -> FVS -> NC). Nenhuma outra NC é tocada.
  if p_result = 'approved' then
    for fnc in
      select x.* from public.nonconformities x
      where x.organization_id = n.organization_id and x.wbs_node_id = n.id and x.origin = 'fvs'
        and x.status = 'awaiting_reinspection'
        and nullif(trim(coalesce(x.corrective_action, '')), '') is not null
        and exists (select 1 from public.inspections o
                    where o.organization_id = x.organization_id and o.id = x.inspection_id and o.attempt < ins.attempt)
      order by x.created_at, x.id
      for update of x
    loop
      update public.nonconformities set status = 'resolved' where id = fnc.id and organization_id = fnc.organization_id;
      insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
      values (fnc.organization_id, fnc.project_id, 'nonconformity', fnc.id, 'nc_status', fnc.status::text, 'resolved',
        'FVS de reinspeção aprovada (tentativa ' || ins.attempt || ')', auth.uid());
    end loop;
  end if;
  return digest;
end;
$$;

create or replace function public.change_quality_status(p_node uuid, p_to public.service_quality_status, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
  fnc public.nonconformities;
begin
  select * into n from public.wbs_nodes where id = p_node;
  if not found or not app.can_update_project_services(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;
  select * into n from public.wbs_nodes where id = p_node for update;
  if not app.can_update_project_services(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe atualização' using errcode = 'check_violation';
  end if;
  if n.kind <> 'service' or not app.wbs_chain_active(n.organization_id, n.project_id, n.path) then
    raise exception 'Só serviço ativo muda de status de qualidade' using errcode = 'check_violation';
  end if;
  if (n.quality_status, p_to) not in (('rejected', 'in_correction'), ('in_correction', 'awaiting_reinspection')) then
    raise exception 'Mudança de qualidade inválida. Aprovar e reprovar só pela FVS; depois da reprovação: correção e, depois, reinspeção.'
      using errcode = 'check_violation';
  end if;
  if not app.can_update_project_services(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;
  -- Pedir reinspeção leva junto as NCs de FVS do serviço que estão em correção (serviço travado acima, depois NC).
  -- NC em aberto/análise não é movida (a aprovação segue bloqueada); as demais são ignoradas. Idempotente.
  if p_to = 'in_correction' then
    -- Iniciar a correção do serviço leva junto as NCs de FVS dele ainda em aberto/análise. A máquina da NC não
    -- tem open -> correcting: NC aberta passa por análise (duas linhas de histórico). Outra origem ou status: intacto.
    for fnc in
      select x.* from public.nonconformities x
      where x.organization_id = n.organization_id and x.wbs_node_id = n.id and x.origin = 'fvs'
        and x.status in ('open', 'analysis')
      order by x.created_at, x.id
      for update of x
    loop
      if fnc.status = 'open' then
        update public.nonconformities set status = 'analysis' where id = fnc.id and organization_id = fnc.organization_id;
        insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
        values (fnc.organization_id, fnc.project_id, 'nonconformity', fnc.id, 'nc_status', 'open', 'analysis',
          -- A etapa de análise é pulada: o histórico diz isso, sem fingir que houve análise de causa.
          'Análise não registrada: correção iniciada pelo serviço (etapa automática)', auth.uid());
      end if;
      update public.nonconformities set status = 'correcting' where id = fnc.id and organization_id = fnc.organization_id;
      insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
      values (fnc.organization_id, fnc.project_id, 'nonconformity', fnc.id, 'nc_status', 'analysis', 'correcting',
        'Correção iniciada pelo serviço', auth.uid());
    end loop;
  end if;
  if p_to = 'awaiting_reinspection' then
    -- NC de FVS ainda em aberto/análise: a correção precisa ter sido iniciada antes do pedido de reinspeção.
    select x.* into fnc from public.nonconformities x
    where x.organization_id = n.organization_id and x.wbs_node_id = n.id and x.origin = 'fvs'
      and x.status in ('open', 'analysis')
    order by x.created_at, x.id limit 1 for update of x;
    if found then
      raise exception 'A NC «%» ainda não está em correção; inicie a correção antes de pedir reinspeção', fnc.title
        using errcode = 'check_violation';
    end if;
    for fnc in
      select x.* from public.nonconformities x
      where x.organization_id = n.organization_id and x.wbs_node_id = n.id and x.origin = 'fvs' and x.status = 'correcting'
      order by x.created_at, x.id
      for update of x
    loop
      if nullif(trim(coalesce(fnc.corrective_action, '')), '') is null then
        raise exception 'Preencha a ação corretiva da NC «%» antes de pedir reinspeção', fnc.title
          using errcode = 'check_violation';
      end if;
      update public.nonconformities set status = 'awaiting_reinspection' where id = fnc.id and organization_id = fnc.organization_id;
      insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
      values (fnc.organization_id, fnc.project_id, 'nonconformity', fnc.id, 'nc_status', fnc.status::text,
        'awaiting_reinspection', 'Reinspeção pedida pelo serviço', auth.uid());
    end loop;
  end if;
  perform set_config('app.status_reason', coalesce(nullif(trim(p_reason), ''), ''), true);
  update public.wbs_nodes set quality_status = p_to where id = n.id;
  perform set_config('app.status_reason', '', true);
end;
$$;

revoke execute on function public.conclude_inspection(uuid, public.inspection_status, text, public.nc_severity),
  public.change_quality_status(uuid, public.service_quality_status, text) from public, anon;
grant execute on function public.conclude_inspection(uuid, public.inspection_status, text, public.nc_severity),
  public.change_quality_status(uuid, public.service_quality_status, text) to authenticated;

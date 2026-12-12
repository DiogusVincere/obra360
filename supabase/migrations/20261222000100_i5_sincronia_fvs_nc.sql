-- I5 — Sincronia FVS ↔ serviço ↔ NC.
-- Hoje o pedido de reinspeção do serviço e a resolução da NC de FVS são passos manuais separados, e a equipe
-- precisa lembrar de mover a NC. Esta migração liga os dois:
--   1. change_quality_status('awaiting_reinspection'): NC de origem FVS do serviço em 'correcting' vai para
--      'awaiting_reinspection' na mesma transação, exigindo ação corretiva preenchida.
--   1b. change_quality_status('in_correction'): NC de FVS do serviço em 'analysis' vai para 'correcting'; NC em 'open'
--       só é movida (open -> analysis -> correcting) por quem gerencia NC (admin/engenheiro). Pedir reinspeção com NC
--       fvs ainda em open/analysis é recusado.
--   2. conclude_inspection('approved'): NC de origem FVS do serviço em 'awaiting_reinspection', gerada por tentativa
--      anterior e com ação corretiva, vai para 'resolved'. NC de FVS em 'awaiting_reinspection' sem ação corretiva
--      (dado antigo) bloqueia a aprovação.
-- Reprovação na reinspeção não muda nada: a decisão continua sendo do RT. NC em open/analysis/correcting não é tocada
-- (a aprovação segue bloqueada pela regra existente). Todas as leituras e escritas de NC, FVS e serviço filtram
-- organization_id e project_id do serviço; guardas são fail-closed (NULL nunca libera). Assinaturas, security definer,
-- search_path e grants preservados.
-- Reversão: recriar as três funções (incl. change_nonconformity_status) com o corpo de 20261211000100_m07a_fvs_nc.sql (create or replace). NCs já movidas
-- permanecem no novo status (o histórico registra a origem da mudança).

create or replace function public.conclude_inspection(p_inspection uuid, p_result public.inspection_status, p_reason text default null,
  p_severity public.nc_severity default 'medium')
returns text language plpgsql security definer set search_path = '' as $$
declare
  ins public.inspections;
  n public.wbs_nodes;
  digest text;
  failed text;
  fnc public.nonconformities;
  moved int;
  why text := nullif(btrim(coalesce(p_reason, ''), E' \t\r\n'), '');
begin
  if auth.uid() is null then
    raise exception 'Sem permissão para concluir esta FVS' using errcode = 'insufficient_privilege';
  end if;
  if p_result is null or p_result not in ('approved', 'rejected') then
    raise exception 'Resultado deve ser aprovado ou reprovado' using errcode = 'invalid_parameter_value';
  end if;
  select * into ins from public.inspections where id = p_inspection;
  if not found or ins.created_by is distinct from auth.uid()
     or coalesce(app.can_validate_quality(ins.organization_id), false) is not true
     or coalesce(app.can_read_project_internal(ins.organization_id, ins.project_id), false) is not true then
    raise exception 'Sem permissão para concluir esta FVS' using errcode = 'insufficient_privilege';
  end if;
  -- Mesma ordem de travas do início: serviço, depois FVS, depois NC.
  select * into n from public.wbs_nodes
  where id = ins.wbs_node_id and organization_id = ins.organization_id and project_id = ins.project_id for update;
  if not found then
    raise exception 'Serviço da FVS não encontrado' using errcode = 'check_violation';
  end if;
  select * into ins from public.inspections
  where id = p_inspection and organization_id = n.organization_id and project_id = n.project_id for update;
  if not found then
    raise exception 'FVS não encontrada' using errcode = 'check_violation';
  end if;
  -- Papel conferido de novo depois das travas.
  if ins.created_by is distinct from auth.uid() or coalesce(app.can_validate_quality(ins.organization_id), false) is not true then
    raise exception 'Sem permissão para concluir esta FVS' using errcode = 'insufficient_privilege';
  end if;
  if ins.status <> 'draft' then
    if ins.status = p_result then return ins.content_hash; end if;
    raise exception 'FVS já concluída' using errcode = 'check_violation';
  end if;
  if not coalesce(app.project_open_for_wbs(ins.organization_id, ins.project_id), false) then
    raise exception 'Obra arquivada ou cancelada não recebe inspeção' using errcode = 'check_violation';
  end if;
  if not coalesce(app.wbs_chain_active(n.organization_id, n.project_id, n.path), false) or n.requires_inspection is not true
     or n.op_status is distinct from 'finished'
     or n.quality_status is null or n.quality_status not in ('awaiting_inspection', 'awaiting_reinspection')
     or coalesce(app.inspection_stale(ins), true) then
    raise exception 'O serviço foi reaberto ou alterado depois do início desta FVS. Descarte-a e inicie outra.'
      using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.inspection_template_items it
             left join public.inspection_answers a on a.inspection_id = ins.id and a.item_id = it.id
             where it.version_id = ins.template_version_id and it.required and a.id is null) then
    raise exception 'Responda todos os itens obrigatórios' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id
             and a.answer = 'not_applicable' and nullif(btrim(coalesce(a.justification, ''), E' \t\r\n'), '') is null) then
    raise exception 'Item "não se aplica" exige justificativa' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id
             and a.answer = 'non_conforming' and nullif(btrim(coalesce(a.justification, ''), E' \t\r\n'), '') is null) then
    raise exception 'Descreva o problema de cada item não conforme' using errcode = 'check_violation';
  end if;
  if p_result = 'approved' then
    if exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id and a.answer = 'non_conforming') then
      raise exception 'Há item não conforme: reprove a FVS' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id and a.answer = 'conforming') then
      raise exception 'Nenhum item foi verificado como conforme: não é possível aprovar' using errcode = 'check_violation';
    end if;
    -- Trava as NCs de FVS do serviço antes de checar e aprovar: nenhuma muda de status entre a checagem e a resolução.
    perform 1 from public.nonconformities x
    where x.organization_id = n.organization_id and x.project_id = n.project_id and x.wbs_node_id = n.id and x.origin = 'fvs'
      and x.status in ('open', 'analysis', 'correcting', 'awaiting_reinspection')
    order by x.created_at, x.id
    for update of x;
    -- NC aberta por FVS anterior deste serviço precisa ter a correção concluída (em reinspeção ou adiante).
    if exists (select 1 from public.nonconformities nc where nc.organization_id = n.organization_id
               and nc.project_id = n.project_id and nc.wbs_node_id = n.id and nc.origin = 'fvs'
               and nc.status in ('open', 'analysis', 'correcting')) then
      raise exception 'Há NC deste serviço ainda em aberto ou em correção. Leve-a para reinspeção antes de aprovar.'
        using errcode = 'check_violation';
    end if;
    -- NC de FVS em reinspeção sem ação corretiva não é ignorada: a aprovação é bloqueada até o engenheiro preenchê-la.
    select x.* into fnc from public.nonconformities x
    where x.organization_id = n.organization_id and x.project_id = n.project_id and x.wbs_node_id = n.id
      and x.origin = 'fvs' and x.status = 'awaiting_reinspection'
      and nullif(btrim(coalesce(x.corrective_action, ''), E' \t\r\n'), '') is null
    order by x.created_at, x.id limit 1;
    if found then
      raise exception 'A NC «%» aguarda reinspeção sem ação corretiva. Preencha a ação corretiva antes de aprovar.', fnc.title
        using errcode = 'check_violation';
    end if;
  end if;
  if p_result = 'rejected' and why is null then
    raise exception 'Escreva o motivo da reprovação' using errcode = 'check_violation';
  end if;

  digest := app.close_inspection(ins.id, p_result, why);

  perform set_config('app.status_reason', coalesce(why, 'FVS aprovada'), true);
  update public.wbs_nodes
  set quality_status = case when p_result = 'approved' then 'approved' else 'rejected' end::public.service_quality_status
  where id = n.id and organization_id = n.organization_id and project_id = n.project_id;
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
  -- é resolvida aqui (mesma transação; já travadas acima). Nenhuma outra NC é tocada.
  if p_result = 'approved' then
    for fnc in
      select x.* from public.nonconformities x
      where x.organization_id = n.organization_id and x.project_id = n.project_id and x.wbs_node_id = n.id
        and x.origin = 'fvs' and x.status = 'awaiting_reinspection'
        and nullif(btrim(coalesce(x.corrective_action, ''), E' \t\r\n'), '') is not null
        and exists (select 1 from public.inspections o
                    where o.organization_id = x.organization_id and o.project_id = x.project_id
                      and o.id = x.inspection_id and o.attempt < ins.attempt)
      order by x.created_at, x.id
      for update of x
    loop
      update public.nonconformities set status = 'resolved'
      where id = fnc.id and organization_id = fnc.organization_id and project_id = fnc.project_id
        and status = 'awaiting_reinspection';
      get diagnostics moved = row_count;
      if moved = 1 then
        insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
        values (fnc.organization_id, fnc.project_id, 'nonconformity', fnc.id, 'nc_status', 'awaiting_reinspection', 'resolved',
          'FVS de reinspeção aprovada (tentativa ' || ins.attempt || ', inspeção ' || ins.id || ')', auth.uid());
      end if;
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
  can_nc boolean;
begin
  -- Decisão de permissão (I5): a RPC de NC (change_nonconformity_status) deixa a equipe de campo (can_update_services)
  -- só fazer analysis -> correcting e correcting -> awaiting_reinspection; open -> analysis é do gestor
  -- (admin/engenheiro). Logo, aqui o colaborador leva para correção só NC de FVS já em 'analysis'; NC em 'open' só é
  -- movida (open -> analysis -> correcting) se o chamador também gerencia NC. Sem isso, a NC fica como está e
  -- "Pedir reinspeção" é recusado até o engenheiro iniciar a correção da NC.
  if auth.uid() is null then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;
  if p_to is null then
    raise exception 'Informe o novo status de qualidade do serviço' using errcode = 'check_violation';
  end if;
  select * into n from public.wbs_nodes where id = p_node;
  if not found or coalesce(app.can_update_project_services(n.organization_id, n.project_id), false) is not true then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;
  select * into n from public.wbs_nodes
  where id = p_node and organization_id = n.organization_id and project_id = n.project_id for update;
  if not found or coalesce(app.can_update_project_services(n.organization_id, n.project_id), false) is not true then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;
  if not coalesce(app.project_open_for_wbs(n.organization_id, n.project_id), false) then
    raise exception 'Obra arquivada ou cancelada não recebe atualização' using errcode = 'check_violation';
  end if;
  if n.kind <> 'service' or not coalesce(app.wbs_chain_active(n.organization_id, n.project_id, n.path), false) then
    raise exception 'Só serviço ativo muda de status de qualidade' using errcode = 'check_violation';
  end if;
  if not coalesce((n.quality_status, p_to) in (('rejected', 'in_correction'), ('in_correction', 'awaiting_reinspection')), false) then
    raise exception 'Mudança de qualidade inválida. Aprovar e reprovar só pela FVS; depois da reprovação: correção e, depois, reinspeção.'
      using errcode = 'check_violation';
  end if;
  can_nc := coalesce(app.can_manage_projects(n.organization_id), false);
  -- Serviço já travado; agora as NCs de FVS dele (mesma ordem de travas da aprovação), antes de ler e mover.
  perform 1 from public.nonconformities x
  where x.organization_id = n.organization_id and x.project_id = n.project_id and x.wbs_node_id = n.id and x.origin = 'fvs'
    and x.status in ('open', 'analysis', 'correcting')
  order by x.created_at, x.id
  for update of x;
  if p_to = 'in_correction' then
    -- Iniciar a correção leva junto as NCs de FVS do serviço: 'analysis' -> 'correcting' (qualquer um com permissão
    -- de serviço) e 'open' -> 'analysis' -> 'correcting' (só quem gerencia NC). Outra origem ou status: intacto.
    for fnc in
      select x.* from public.nonconformities x
      where x.organization_id = n.organization_id and x.project_id = n.project_id and x.wbs_node_id = n.id
        and x.origin = 'fvs' and (x.status = 'analysis' or (x.status = 'open' and can_nc))
      order by x.created_at, x.id
      for update of x
    loop
      if fnc.status = 'open' then
        update public.nonconformities set status = 'analysis'
        where id = fnc.id and organization_id = fnc.organization_id and project_id = fnc.project_id and status = 'open';
        insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
        values (fnc.organization_id, fnc.project_id, 'nonconformity', fnc.id, 'nc_status', 'open', 'analysis',
          -- A etapa de análise é pulada: o histórico diz isso, sem fingir que houve análise de causa.
          'Análise não registrada: correção iniciada pelo serviço (etapa automática)', auth.uid());
      end if;
      update public.nonconformities set status = 'correcting'
      where id = fnc.id and organization_id = fnc.organization_id and project_id = fnc.project_id and status = 'analysis';
      insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
      values (fnc.organization_id, fnc.project_id, 'nonconformity', fnc.id, 'nc_status', 'analysis', 'correcting',
        'Correção iniciada pelo serviço', auth.uid());
    end loop;
  end if;
  if p_to = 'awaiting_reinspection' then
    -- NC de FVS ainda em aberto/análise: a correção precisa ter sido iniciada antes do pedido de reinspeção.
    select x.* into fnc from public.nonconformities x
    where x.organization_id = n.organization_id and x.project_id = n.project_id and x.wbs_node_id = n.id
      and x.origin = 'fvs' and x.status in ('open', 'analysis')
    order by x.created_at, x.id limit 1;
    if found then
      if can_nc then
        raise exception 'A NC «%» ainda não está em correção; inicie a correção antes de pedir reinspeção', fnc.title
          using errcode = 'check_violation';
      end if;
      raise exception 'A NC «%» ainda não está em correção; peça ao engenheiro para iniciar a correção antes de pedir reinspeção', fnc.title
        using errcode = 'check_violation';
    end if;
    -- Pedir reinspeção leva junto as NCs de FVS do serviço que estão em correção. Idempotente.
    for fnc in
      select x.* from public.nonconformities x
      where x.organization_id = n.organization_id and x.project_id = n.project_id and x.wbs_node_id = n.id
        and x.origin = 'fvs' and x.status = 'correcting'
      order by x.created_at, x.id
      for update of x
    loop
      if nullif(btrim(coalesce(fnc.corrective_action, ''), E' \t\r\n'), '') is null then
        raise exception 'Preencha a ação corretiva da NC «%» antes de pedir reinspeção', fnc.title
          using errcode = 'check_violation';
      end if;
      update public.nonconformities set status = 'awaiting_reinspection'
      where id = fnc.id and organization_id = fnc.organization_id and project_id = fnc.project_id and status = 'correcting';
      insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
      values (fnc.organization_id, fnc.project_id, 'nonconformity', fnc.id, 'nc_status', 'correcting',
        'awaiting_reinspection', 'Reinspeção pedida pelo serviço', auth.uid());
    end loop;
  end if;
  perform set_config('app.status_reason', coalesce(nullif(btrim(coalesce(p_reason, ''), E' \t\r\n'), ''), ''), true);
  update public.wbs_nodes set quality_status = p_to
  where id = n.id and organization_id = n.organization_id and project_id = n.project_id;
  perform set_config('app.status_reason', '', true);
end;
$$;

-- Resolução manual de NC de FVS (legada ou não): mesma ordem de travas; descarta rascunho velho de reinspeção na volta
-- à correção/novo pedido; grava o id da reinspeção aprovada na trilha.
create or replace function public.change_nonconformity_status(p_nc uuid, p_to public.nc_status, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  nc public.nonconformities;
  field_step boolean;
  why text := nullif(trim(coalesce(p_reason, '')), '');
  d public.inspections;
  appr uuid;
  trail text;
begin
  select * into nc from public.nonconformities where id = p_nc;
  if not found or not (app.can_manage_projects(nc.organization_id)
      or app.can_update_project_services(nc.organization_id, nc.project_id)) then
    raise exception 'Sem permissão para alterar esta NC' using errcode = 'insufficient_privilege';
  end if;
  -- Mesma ordem de travas da conclusão da FVS (serviço, depois NC): aprovação e volta à correção não se cruzam.
  if nc.wbs_node_id is not null then
    perform 1 from public.wbs_nodes w where w.id = nc.wbs_node_id for update;
  end if;
  -- Ordem de travas: serviço, FVS, NC. NC de FVS que volta à correção ou entra de novo em reinspeção invalida o
  -- rascunho de reinspeção: respostas registradas antes do retrabalho não podem resolvê-la. O rascunho é descartado
  -- (a transação inteira desfaz se a mudança for recusada) e a reinspeção exige nova tentativa.
  if nc.origin = 'fvs' and nc.wbs_node_id is not null
     and (nc.status, p_to) in (('awaiting_reinspection', 'correcting'), ('correcting', 'awaiting_reinspection')) then
    for d in select i.* from public.inspections i
      where i.organization_id = nc.organization_id and i.project_id = nc.project_id and i.wbs_node_id = nc.wbs_node_id
        and i.status = 'draft' order by i.id for update loop
      perform app.close_inspection(d.id, 'discarded',
        'Descartada: a NC voltou à correção ou pediu nova reinspeção depois do início desta FVS');
    end loop;
  end if;
  select * into nc from public.nonconformities where id = p_nc for update;
  -- Equipe de campo com permissão de atualizar serviços leva a NC à correção e pede a reinspeção; o resto é do gestor.
  field_step := found and (nc.status, p_to) in (('analysis', 'correcting'), ('correcting', 'awaiting_reinspection'));
  if not found or not (app.can_manage_projects(nc.organization_id)
      or (field_step and app.can_update_project_services(nc.organization_id, nc.project_id))) then
    raise exception 'Sem permissão para alterar esta NC' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(nc.organization_id, nc.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe alteração' using errcode = 'check_violation';
  end if;
  if not ((nc.status, p_to) in (('open', 'analysis'), ('analysis', 'correcting'), ('correcting', 'awaiting_reinspection'),
      ('awaiting_reinspection', 'resolved'), ('awaiting_reinspection', 'correcting'), ('resolved', 'closed'))
      or (p_to = 'cancelled' and nc.status not in ('closed', 'cancelled'))) then
    raise exception 'Mudança de status da NC inválida para a etapa atual' using errcode = 'check_violation';
  end if;
  if nc.origin = 'fvs' and (nc.status, p_to) = ('awaiting_reinspection', 'correcting') and exists (
      select 1 from public.inspections i join public.inspections r on r.id = nc.inspection_id
      where i.organization_id = nc.organization_id and i.wbs_node_id = nc.wbs_node_id
        and i.status = 'approved' and i.attempt > r.attempt) then
    raise exception 'O serviço já foi aprovado na reinspeção. Registre uma nova NC se houver outro problema.'
      using errcode = 'check_violation';
  end if;
  if p_to = 'resolved' and nc.corrective_action is null then
    raise exception 'Registre a ação corretiva antes de resolver' using errcode = 'check_violation';
  end if;
  -- NC de FVS só se resolve com reinspeção aprovada do serviço depois dela.
  if p_to = 'resolved' and nc.origin = 'fvs' and not exists (
      select 1 from public.inspections i join public.inspections r on r.id = nc.inspection_id
      where i.organization_id = nc.organization_id and i.wbs_node_id = nc.wbs_node_id
        and i.status = 'approved' and i.attempt > r.attempt) then
    raise exception 'NC de FVS só é resolvida depois da reinspeção aprovada' using errcode = 'check_violation';
  end if;
  trail := why;
  if p_to = 'resolved' and nc.origin = 'fvs' then
    select i.id into appr from public.inspections i join public.inspections r on r.id = nc.inspection_id
    where i.organization_id = nc.organization_id and i.wbs_node_id = nc.wbs_node_id
      and i.status = 'approved' and i.attempt > r.attempt order by i.attempt desc limit 1;
    trail := coalesce(why || E'\n', '') || 'Resolução manual autorizada pela reinspeção aprovada (inspeção ' || appr || ')';
  end if;
  if why is null and ((nc.status, p_to) = ('awaiting_reinspection', 'correcting') or p_to in ('closed', 'cancelled')) then
    raise exception 'Escreva o motivo desta mudança' using errcode = 'check_violation';
  end if;
  if not (app.can_manage_projects(nc.organization_id)
      or (field_step and app.can_update_project_services(nc.organization_id, nc.project_id))) then
    raise exception 'Sem permissão para alterar esta NC' using errcode = 'insufficient_privilege';
  end if;
  update public.nonconformities
  set status = p_to,
      closed_at = case when p_to in ('closed', 'cancelled') then now() end,
      closed_by = case when p_to in ('closed', 'cancelled') then auth.uid() end
  where id = nc.id;
  insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
  values (nc.organization_id, nc.project_id, 'nonconformity', nc.id, 'nc_status', nc.status::text, p_to::text, trail, auth.uid());
end;
$$;

revoke execute on function public.conclude_inspection(uuid, public.inspection_status, text, public.nc_severity),
  public.change_quality_status(uuid, public.service_quality_status, text) from public, anon;
grant execute on function public.conclude_inspection(uuid, public.inspection_status, text, public.nc_severity),
  public.change_quality_status(uuid, public.service_quality_status, text) to authenticated;

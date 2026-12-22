-- Exportação: paginação por chave. Com OFFSET, uma linha gravada pela equipe antes da posição lida deslocava as páginas
-- seguintes (uma linha omitida, outra repetida) e a exportação terminava "pronta". Agora a página pode começar depois de
-- uma linha (p_after: a última da página anterior, só a chave primária importa). Sem p_after, o comportamento é o de antes.
-- Reversão: recriar a função da migração c04 (5 argumentos) e apagar esta.
drop function public.data_export_page(uuid, uuid, text, bigint, int);

create function public.data_export_page(p_export uuid, p_lease uuid, p_table text, p_offset bigint, p_limit int,
  p_after jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_org uuid := app.data_export_org(p_export, p_lease);
  s record;
  v_rows jsonb;
  v_after text := '';
  v_key text;
  v_missing boolean;
begin
  if p_offset is null or p_offset < 0 or p_limit is null or p_limit not between 1 and 2000 then
    raise exception 'Página inválida' using errcode = '22023';
  end if;
  select * into s from app.data_export_source(p_table);
  if p_after is not null then
    -- Mesma lista de colunas da ordenação, lida do registro-cursor (r.coluna em vez de t.coluna).
    v_key := regexp_replace(s.order_by, '(^|, )t\.', '\1r.', 'g');
    execute format('select %s from jsonb_populate_record(null::public.%I, $1) r',
      replace(v_key, ', ', ' is null or ') || ' is null', p_table) into v_missing using p_after;
    -- Cursor sem a chave faria a comparação dar nulo e a exportação terminaria sem o resto da tabela: recusa.
    if v_missing then
      raise exception 'Cursor sem a chave da tabela' using errcode = '22023';
    end if;
    v_after := format(' and (%s) > (select %s from jsonb_populate_record(null::public.%I, $6) r)', s.order_by, v_key, p_table);
  end if;
  -- Lista branca quando existe (perfis e auditoria); senão, todas as colunas menos as excluídas.
  execute format(
    'select coalesce(jsonb_agg(case when cardinality($5) > 0 then (select coalesce(jsonb_object_agg(c.key, c.value), ''{}'') '
    || 'from jsonb_each(to_jsonb(t)) c where c.key = any ($5) and not (c.key = any ($2))) else to_jsonb(t) - $2 end '
    || 'order by %1$s), ''[]'') from '
    || '(select * from public.%2$I t where %3$s%4$s order by %1$s offset $3 limit $4) t',
    s.order_by, p_table, s.filter, v_after)
  into v_rows using v_org, s.excluded, p_offset, p_limit, s.included, p_after;
  if p_table = 'invitations' then
    select coalesce(jsonb_agg(app.data_export_mask_invite(x.e) order by x.n), '[]') into v_rows
    from jsonb_array_elements(v_rows) with ordinality as x(e, n);
  end if;
  -- A auditoria guarda cópias das linhas: as colunas excluídas de qualquer tabela também saem de old_data/new_data.
  if p_table = 'audit_logs' then
    -- Colunas excluídas de qualquer tabela + segredos técnicos fixos, em qualquer nível das cópias.
    select coalesce(jsonb_agg(e || jsonb_build_object(
      'old_data', case when e ->> 'table_name' = 'invitations'
        then app.data_export_mask_invite(app.data_export_strip(e -> 'old_data', k.secret))
        else app.data_export_strip(e -> 'old_data', k.secret) end,
      'new_data', case when e ->> 'table_name' = 'invitations'
        then app.data_export_mask_invite(app.data_export_strip(e -> 'new_data', k.secret))
        else app.data_export_strip(e -> 'new_data', k.secret) end)
      order by x.n), '[]')
    into v_rows
    from jsonb_array_elements(v_rows) with ordinality as x(e, n),
      lateral (select array(select unnest(excluded_columns) from app.data_export_tables
        union select unnest(array['lease', 'lease_until', 'cleanup_claimed_at', 'links_window_start', 'links_in_window',
          'token_hash', 'ip', 'user_agent', 'phone'])) as secret) k;
  end if;
  return v_rows;
end;
$$;

revoke execute on function public.data_export_page(uuid, uuid, text, bigint, int, jsonb) from public, anon, authenticated;
grant execute on function public.data_export_page(uuid, uuid, text, bigint, int, jsonb) to service_role;

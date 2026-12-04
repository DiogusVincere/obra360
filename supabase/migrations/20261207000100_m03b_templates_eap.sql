-- Módulo 3 parte B — Templates de EAP (US-09 e US-11).
-- Cada empresa recebe um template residencial DEMONSTRATIVO (ponto de partida, validar com o RT) e pode salvar a EAP
-- de uma obra como template próprio. Aplicar copia a árvore para a obra; mudanças na obra não afetam o template.
-- Nós de template são imutáveis: corrigir = editar a EAP de uma obra e salvar de novo.
-- Escrita só pelas RPCs e pelo seed, executados pelo dono das funções (postgres, com BYPASSRLS, como no C-01).
-- O template é da empresa: toda a equipe interna lê, mesmo sem vínculo com a obra de origem.
--
-- Reversão (base vazia ou cópia descartável):
--   drop trigger seed_demo_wbs_template on public.organizations;
--   drop function app.guard_demo_wbs_template(), app.organization_open_for_templates(uuid) (após as tabelas);
--   drop function public.apply_wbs_template(uuid, uuid, uuid), public.save_wbs_as_template(uuid, text, text),
--     app.seed_demo_wbs_template(uuid), app.organizations_seed_wbs_template();
--   drop table public.wbs_template_nodes, public.wbs_templates;

create table public.wbs_templates (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Nulo quando criado pelo sistema (template demonstrativo).
  created_by uuid default auth.uid() references auth.users(id),
  archived_at timestamptz,
  name text not null check (length(trim(name)) between 1 and 120),
  description text check (length(description) <= 1000),
  project_type public.project_type,
  is_demo boolean not null default false,
  unique (organization_id, id)
);
create index wbs_templates_org_idx on public.wbs_templates (organization_id, archived_at, name);
create unique index wbs_templates_one_demo on public.wbs_templates (organization_id) where is_demo;
alter table public.wbs_templates enable row level security;
alter table public.wbs_templates force row level security;
revoke all on public.wbs_templates from public, anon, authenticated;
grant select on public.wbs_templates to authenticated;
grant update (name, description, project_type, archived_at) on public.wbs_templates to authenticated;

create table public.wbs_template_nodes (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id),
  template_id uuid not null,
  parent_id uuid,
  kind public.wbs_node_kind not null,
  position int not null default 0,
  name text not null check (length(trim(name)) between 1 and 200),
  description text check (length(description) <= 4000),
  default_weight numeric not null default 0 check (default_weight >= 0 and default_weight < 'Infinity'),
  unit text check (length(unit) <= 20),
  requires_inspection boolean,
  is_hidden_work boolean,
  unique (organization_id, template_id, id),
  foreign key (organization_id, template_id) references public.wbs_templates(organization_id, id),
  foreign key (organization_id, template_id, parent_id) references public.wbs_template_nodes(organization_id, template_id, id),
  check (parent_id is distinct from id),
  constraint wbs_template_nodes_kind_fields check (
    (kind = 'group' and unit is null and requires_inspection is null and is_hidden_work is null)
    or (kind = 'service' and requires_inspection is not null and is_hidden_work is not null)
  )
);
create index wbs_template_nodes_parent_idx on public.wbs_template_nodes (organization_id, template_id, parent_id, position);
alter table public.wbs_template_nodes enable row level security;
alter table public.wbs_template_nodes force row level security;
revoke all on public.wbs_template_nodes from public, anon, authenticated;
grant select on public.wbs_template_nodes to authenticated;

create trigger set_updated_at before update on public.wbs_templates for each row execute function app.set_updated_at();
create trigger forbid_org_change before update on public.wbs_templates for each row execute function app.forbid_org_change();
create trigger audit after insert or update or delete on public.wbs_templates for each row execute function app.audit();
create trigger audit after insert or update or delete on public.wbs_template_nodes
  for each row execute function app.audit();
create trigger immutable before update or delete on public.wbs_template_nodes
  for each row execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.wbs_template_nodes
  for each statement execute function app.prevent_change();

-- Demonstrativo: nome e descrição carregam o aviso de validação pelo RT; a empresa só pode arquivá-lo.
create function app.guard_demo_wbs_template()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.is_demo and (new.name, new.description, new.project_type, new.is_demo)
      is distinct from (old.name, old.description, old.project_type, old.is_demo) then
    raise exception 'Template demonstrativo não pode ser editado; só arquivado' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
revoke execute on function app.guard_demo_wbs_template() from public, anon, authenticated;
create trigger guard_demo before update on public.wbs_templates
  for each row execute function app.guard_demo_wbs_template();

-- Empresa aberta para escrita no catálogo de templates (G-03 bloq. 1). FOR SHARE serializa com o arquivamento.
create function app.organization_open_for_templates(p_org uuid)
returns boolean language sql security definer set search_path = '' as $$
  select exists (select 1 from public.organizations o where o.id = p_org and o.archived_at is null for share);
$$;
revoke execute on function app.organization_open_for_templates(uuid) from public, anon, authenticated;

-- Equipe interna lê; cliente não vê templates. Admin e engenheiro renomeiam e arquivam.
create policy wbs_templates_select on public.wbs_templates for select to authenticated
  using (app.is_staff(organization_id));
create policy wbs_templates_update on public.wbs_templates for update to authenticated
  using (app.can_manage_projects(organization_id) and exists (select 1 from public.organizations o
    where o.id = organization_id and o.archived_at is null))
  with check (app.can_manage_projects(organization_id) and exists (select 1 from public.organizations o
    where o.id = organization_id and o.archived_at is null));
create policy wbs_template_nodes_select on public.wbs_template_nodes for select to authenticated
  using (app.is_staff(organization_id));

-- ---------------------------------------------------------------------------------------------------------------
-- Template residencial DEMONSTRATIVO
-- ---------------------------------------------------------------------------------------------------------------
-- Estrutura genérica de obra residencial (concreto armado e alvenaria de vedação), sem requisito normativo.
-- Pesos zerados de propósito: a EAP aplicada mostra "pesos não definidos" até o engenheiro definir a participação
-- de cada item (ADR-0013). Obra oculta marcada só onde o serviço costuma ser coberto; inspeção não é exigida por
-- padrão. Tudo é ponto de partida: itens, tipologia, inspeções e ocultos são decisão do responsável técnico.
create function app.seed_demo_wbs_template(p_org uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  tpl uuid := app.uuid_v7();
  grp uuid;
  g record;
  s record;
begin
  if exists (select 1 from public.wbs_templates where organization_id = p_org and is_demo) then
    return null;
  end if;
  insert into public.wbs_templates (id, organization_id, name, description, project_type, is_demo, created_by)
  values (tpl, p_org, 'Residencial unifamiliar — DEMONSTRATIVO',
    'Modelo DEMONSTRATIVO, genérico e editável. Não é projeto, especificação nem garantia de conformidade. '
    || 'Itens, tipologia de fundação e estrutura, pesos, inspeções e obras ocultas devem ser conferidos pelo '
    || 'responsável técnico com os projetos da obra.',
    'residential_new', true, null);
  for g in
    select * from (values
      (1, 'Serviços preliminares'), (2, 'Fundações'), (3, 'Estrutura'), (4, 'Alvenaria e vedações'),
      (5, 'Cobertura'), (6, 'Instalações elétricas'), (7, 'Instalações hidrossanitárias'), (8, 'Impermeabilização'),
      (9, 'Revestimentos'), (10, 'Esquadrias'), (11, 'Pintura'), (12, 'Limpeza e entrega')) as v(pos, name)
  loop
    grp := app.uuid_v7();
    insert into public.wbs_template_nodes (id, organization_id, template_id, kind, position, name, created_by)
    values (grp, p_org, tpl, 'group', g.pos, g.name, null);
    for s in
      select * from (values
        (1, 1, 'Ligações provisórias de água e energia', false), (1, 2, 'Canteiro e tapume', false),
        (1, 3, 'Locação da obra', false),
        (2, 1, 'Escavação', false), (2, 2, 'Lastro e regularização', false),
        (2, 3, 'Fôrmas, armação e concretagem da fundação', true), (2, 4, 'Baldrames e vigas de fundação', true),
        (2, 5, 'Reaterro e apiloamento', false),
        (3, 1, 'Fôrmas e escoramento', false), (3, 2, 'Armação', true), (3, 3, 'Concretagem e cura', false),
        (3, 4, 'Desforma e reescoramento', false),
        (4, 1, 'Alvenaria de vedação', false), (4, 2, 'Vergas e contravergas', false),
        (5, 1, 'Estrutura do telhado', false), (5, 2, 'Colocação de telhas', false),
        (5, 3, 'Calhas, rufos e condutores', false), (5, 4, 'Forro', false),
        (6, 1, 'Entrada de energia e quadro', false), (6, 2, 'Eletrodutos embutidos', true),
        (6, 3, 'Fiação e acabamentos elétricos', false),
        (7, 1, 'Reservatório e água fria', false), (7, 2, 'Tubulações embutidas', true),
        (7, 3, 'Esgoto e águas pluviais enterrados', true), (7, 4, 'Louças e metais', false),
        (8, 1, 'Impermeabilização de áreas molhadas', true),
        (9, 1, 'Chapisco', false), (9, 2, 'Emboço e reboco', false), (9, 3, 'Contrapiso', false),
        (9, 4, 'Piso cerâmico', false), (9, 5, 'Revestimento cerâmico de parede', false),
        (9, 6, 'Soleiras, peitoris e bancadas', false),
        (10, 1, 'Portas', false), (10, 2, 'Janelas', false),
        (11, 1, 'Pintura interna', false), (11, 2, 'Pintura externa', false),
        (12, 1, 'Limpeza final', false), (12, 2, 'Vistoria final e pendências', false),
        (12, 3, 'Documentação de entrega', false)) as v(grp_pos, pos, name, hidden)
      where v.grp_pos = g.pos
    loop
      insert into public.wbs_template_nodes (organization_id, template_id, parent_id, kind, position, name,
        requires_inspection, is_hidden_work, created_by)
      values (p_org, tpl, grp, 'service', s.pos, s.name, false, s.hidden, null);
    end loop;
  end loop;
  return tpl;
end;
$$;
revoke execute on function app.seed_demo_wbs_template(uuid) from public, anon, authenticated;

create function app.organizations_seed_wbs_template()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.seed_demo_wbs_template(new.id);
  return null;
end;
$$;
revoke execute on function app.organizations_seed_wbs_template() from public, anon, authenticated;
create trigger seed_demo_wbs_template after insert on public.organizations
  for each row execute function app.organizations_seed_wbs_template();

-- Empresas já existentes recebem o template demonstrativo.
select app.seed_demo_wbs_template(o.id) from public.organizations o;

-- ---------------------------------------------------------------------------------------------------------------
-- US-09: aplicar template à obra
-- ---------------------------------------------------------------------------------------------------------------
-- Copia a árvore para a raiz da obra ou para dentro de um grupo, depois dos itens que já existem ali.
-- Serviços entram medidos por percentual e sem execução; o engenheiro ajusta método, planejado e pesos na obra.
create function public.apply_wbs_template(p_project uuid, p_template uuid, p_parent uuid default null)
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
  return total;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- US-11: salvar a EAP da obra como template da empresa
-- ---------------------------------------------------------------------------------------------------------------
-- Leva a estrutura ativa (itens inativos e seus descendentes ficam de fora), pesos, unidade, inspeção e obra oculta.
-- Execução, status, datas, responsáveis e visibilidade ao cliente são da obra e não entram no template.
create function public.save_wbs_as_template(p_project uuid, p_name text, p_description text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  proj public.projects;
  tpl uuid := app.uuid_v7();
  r record;
  ids jsonb := '{}';
  new_id uuid;
  total int := 0;
begin
  perform pg_advisory_xact_lock(hashtext(p_project::text));
  select * into proj from public.projects where id = p_project;
  if not found or not app.can_manage_projects(proj.organization_id) then
    raise exception 'Sem permissão para salvar template' using errcode = 'insufficient_privilege';
  end if;
  if not app.organization_open_for_templates(proj.organization_id) then
    raise exception 'Empresa arquivada não recebe templates novos' using errcode = 'check_violation';
  end if;
  -- Revalida o papel depois da trava da empresa (mesma razão de apply_wbs_template).
  if not app.can_manage_projects(proj.organization_id) then
    raise exception 'Sem permissão para salvar template' using errcode = 'insufficient_privilege';
  end if;
  if length(trim(coalesce(p_name, ''))) = 0 then
    raise exception 'Informe o nome do template' using errcode = 'check_violation';
  end if;
  insert into public.wbs_templates (id, organization_id, name, description, project_type)
  values (tpl, proj.organization_id, trim(p_name),
    coalesce(nullif(trim(coalesce(p_description, '')), ''), 'Template da empresa. Revise com o responsável técnico antes de aplicar.'),
    proj.type);
  for r in
    with off as (
      select i.path from public.wbs_nodes i
      where i.organization_id = proj.organization_id and i.project_id = proj.id and not i.active
    )
    select n.*, row_number() over (partition by n.parent_id order by n.position, n.id)::int as seq
    from public.wbs_nodes n
    where n.organization_id = proj.organization_id and n.project_id = proj.id
      and not exists (select 1 from off where off.path operator(extensions.@>) n.path)
    order by extensions.nlevel(n.path), n.position, n.id
  loop
    new_id := app.uuid_v7();
    ids := ids || jsonb_build_object(r.id::text, new_id);
    insert into public.wbs_template_nodes (id, organization_id, template_id, parent_id, kind, position, name,
      description, default_weight, unit, requires_inspection, is_hidden_work)
    values (new_id, proj.organization_id, tpl, (ids ->> r.parent_id::text)::uuid, r.kind, r.seq, r.name,
      r.description, r.weight, r.unit, r.requires_inspection, r.is_hidden_work);
    total := total + 1;
  end loop;
  if total = 0 then
    raise exception 'A EAP desta obra não tem itens ativos para salvar' using errcode = 'check_violation';
  end if;
  return tpl;
end;
$$;

revoke execute on function public.apply_wbs_template(uuid, uuid, uuid) from public, anon;
grant execute on function public.apply_wbs_template(uuid, uuid, uuid) to authenticated;
revoke execute on function public.save_wbs_as_template(uuid, text, text) from public, anon;
grant execute on function public.save_wbs_as_template(uuid, text, text) to authenticated;

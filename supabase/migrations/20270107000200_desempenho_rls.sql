-- Desempenho das políticas de RLS (auth_rls_initplan): auth.uid() passa a (select auth.uid()), que o Postgres avalia
-- uma vez por consulta em vez de uma por linha. Só o desempenho muda: as expressões são as mesmas, quem acessa o quê não.
-- Doze políticas: profiles_select, profiles_update, terms_select, members_select (leitura/edição por linha) e os
-- WITH CHECK de inserção de clients, documents, project_clients, project_members, projects, technical_responsibilities,
-- project_updates e wbs_nodes.
-- Reversão: alter policy <nome> on <tabela> com as mesmas expressões, trocando (select auth.uid()) por auth.uid()
-- (o texto original está nas migrações 20261201000200, 20261204000100, 20261206000100 e 20261213000100).

alter policy profiles_select on public.profiles
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.organization_members m
      where m.profile_id = profiles.id and app.is_staff(m.organization_id)
    )
  );

alter policy profiles_update on public.profiles
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

alter policy terms_select on public.terms_acceptances
  using (profile_id = (select auth.uid()) or app.has_role(organization_id, array['admin']::public.member_role[]));

alter policy members_select on public.organization_members
  using (app.is_staff(organization_id) or profile_id = (select auth.uid()));

alter policy clients_insert on public.clients
  with check (app.can_manage_projects(organization_id) and created_by = (select auth.uid()));

alter policy documents_insert on public.documents
  with check (app.can_manage_projects(organization_id) and created_by = (select auth.uid()));

alter policy project_clients_insert on public.project_clients
  with check (app.can_manage_projects(organization_id) and created_by = (select auth.uid()));

alter policy project_members_insert on public.project_members
  with check (app.can_manage_projects(organization_id) and created_by = (select auth.uid()));

alter policy projects_insert on public.projects
  with check (app.can_manage_projects(organization_id) and created_by = (select auth.uid()));

alter policy technical_responsibilities_insert on public.technical_responsibilities
  with check (app.can_manage_projects(organization_id) and created_by = (select auth.uid()));

alter policy project_updates_insert on public.project_updates
  with check (
    app.can_manage_projects(organization_id)
    and created_by = (select auth.uid())
    and author_id = (select auth.uid())
    and app.project_open_for_wbs(organization_id, project_id)
  );

alter policy wbs_nodes_insert on public.wbs_nodes
  with check (
    app.can_manage_projects(organization_id)
    and created_by = (select auth.uid())
    and app.project_open_for_wbs(organization_id, project_id)
  );

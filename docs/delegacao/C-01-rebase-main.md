# C-01 — Rebase sobre a `main` atualizada

**Para:** Codex · **Data:** 02/12/2026 · **Branch:** `feat/c-01-clientes-obras`

## Por que

A `main` avançou de `dbf39ca` para `1875be9` (fast-forward). Sua branch ainda parte de `dbf39ca`. Entraram:

| Commit | O que muda para você |
|---|---|
| `1984d5c`, `a8c0e11` | Só docs (ADR-0007/0008, protótipo do portal, revisões). Sem impacto no código. |
| `e95dd4e` | Correções G-03: migração `20261202000100_m01_fix_revisao_g03.sql` (documentos legais exatos, limpeza de permissões ao trocar papel), `myMemberships(profileId)`, destino pós-login em `src/features/auth/next.ts`, `MembersView` usando `api.ts`, realtime desligado, testes `05_matriz_completa.sql`. |
| `f8fb900` | Novo visual: `src/shared/ui/base.css` reescrito, componente `src/shared/ui/PageStamp.vue`, fonte Barlow. Classes antigas (`.page`, `.card`, `.list`, `.button`, `.error`, `.warning`, `.notice`) continuam valendo. |
| `1875be9` | Painel da plataforma `/dev` (ADR-0009): migração `20261203000100_painel_plataforma.sql`, **suspensão de empresa** em `app.is_member`/`has_role`/`can_manage_users`, `platform_announcements`, testes `06_painel_plataforma.sql`. |

## Passos

1. Commite seu trabalho atual na branch (inclua `docs/delegacao/C-01-execucao.md`). Não use `git stash` sem tag.
2. `git rebase main`
3. Resolva os conflitos conforme a seção abaixo. Depois de cada arquivo: `git add <arquivo>` e `git rebase --continue`.
4. Faça as mudanças obrigatórias da seção seguinte, num commit separado.
5. Rode as verificações e registre a saída no PR.

## Conflitos esperados e como resolver

- **`src/app/OrgHomeView.vue`** — fique com a versão da `main` (carimbo `PageStamp`, lista `.nav-grid`) e troque o item
  "Obras … chegam no próximo módulo" (classe `soon`) pelo acesso real às obras: um item `.nav-grid` com link para a
  lista de obras **ou** o `<ProjectsList :org-id="orgId" />` logo abaixo da `.nav-grid`, dentro do `v-if="org"`. Mantenha
  o aviso de empresa suspensa (`loaded && !org && !error`). Inclua também o link para **Clientes**.
- **`src/app/router.ts`** — mantenha as duas coisas: a rota `/dev` com `meta: { platform: true }` e o `beforeEach`
  assíncrono da `main`, mais as suas rotas de clientes, obras e responsabilidade técnica.
- **`src/shared/types/database.ts`** — não resolva à mão. Aceite qualquer lado, termine o rebase e regenere
  (`npm run db:types`) com o banco local resetado (todas as migrações aplicadas).
- **`supabase/tests/01_sentinela_rls.sql`** — una as duas versões:
  - mantenha o seu `join information_schema.tables ... table_type = 'BASE TABLE'`;
  - mantenha o teste novo da `main` "anon não tem INSERT/UPDATE/DELETE/TRUNCATE" e ajuste `plan(n)`;
  - allowlist de helpers de `app` para `authenticated` = lista da `main` (inclui `is_platform_admin`) + os seus 7 helpers.

## Mudanças obrigatórias depois do rebase

1. **Renomeie a migração** `20261201000400_c01_clientes_obras.sql` para `20261204000100_c01_clientes_obras.sql`.
   Migrações já mergeadas (`20261202000100`, `20261203000100`) têm timestamp maior; com o nome antigo, um banco que já as
   aplicou recusa a sua ("migração fora de ordem"). Não edite as migrações da `main`.
2. **Renomeie o teste** `05_c01_clientes_obras.sql` para `07_c01_clientes_obras.sql` (o `05` já existe na `main`).
3. **Empresa suspensa (ADR-0009) também vale para o C-01.** Seus helpers usam `app.has_role`, então as políticas já
   bloqueiam. Confira e cubra com pgTAP os caminhos que **não** passam por esses helpers:
   - a Edge Function `project-pdf` (usa `service_role`): antes de gerar URL assinada ou aceitar envio, a checagem de
     permissão precisa passar por RPC/consulta com o JWT do usuário que respeite `has_role`, ou checar
     `organizations.suspended_at is null` explicitamente;
   - políticas de `storage.objects` do bucket `org-files`;
   - RPCs `security definer` suas que consultem `organization_members` direto (linhas ~551 e ~592 da sua migração estão
     atrás de `can_manage_users`, ok; confira as demais).
   Teste mínimo: com a empresa suspensa (`update public.organizations set suspended_at = now()` como `postgres`),
   admin e cliente não leem `clients`, `projects`, `documents` nem `attachments`, e não inserem nada.
4. **Telas novas no visual novo.** Use `PageStamp` como cabeçalho (título + células rótulo/valor quando fizer sentido),
   listas `.list` com `.row-main`/`.row-meta`/`.row-aside`, ações com `.actions`, botões secundários `.button-secondary`,
   etiquetas `.tag`/`.tag-ok`/`.tag-alerta`, e `.crumbs` para voltar ao painel (exemplo em `MembersView.vue`). Não
   crie cores nem fontes novas; os tokens estão no topo de `base.css`. Sem `v-html`.
5. **Não altere** `src/shared/ui/*`, `src/features/platform/*`, `src/features/auth/*` nem as migrações da `main`. Se
   precisar, registre como "mudança solicitada" no PR (regra 2 de `docs/delegacao/README.md`).

## Verificações (definição de pronto)

```sh
npx supabase db reset
npm run db:test      # sentinela + 02..07 passando
npm run db:types     # e commitar database.ts regenerado
npm run lint
npm run typecheck
npm test
npm run build
```

Teste no navegador: login, painel da empresa com acesso a clientes e obras, criação de obra, e um usuário de empresa
suspensa vendo o aviso e sem acesso às obras.

## Entrega

- PR (ou branch pronta) com o rebase + um commit "Ajustar C-01 à main: migração, suspensão e visual".
- No PR: saída das verificações, lista de conflitos resolvidos e qualquer "mudança solicitada".
- Depois disso, a revisão cruzada (revisores do Claude e G-03 do Gemini) roda sobre a branch rebaseada.

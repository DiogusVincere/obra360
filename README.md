# Obra360 (nome provisório)

Plataforma de acompanhamento, registro de evidências e validação de obras. Planejamento em [docs/planejamento/](docs/planejamento/README.md);
regras para agentes de IA em [AGENTS.md](AGENTS.md); delegação de módulos em [docs/delegacao/](docs/delegacao/README.md).

## Requisitos
- Node.js 22+
- Docker Desktop em execução (para o Supabase local)

## Primeira execução
```powershell
npm install
npm run db:start          # sobe Postgres, Auth, Storage locais e aplica supabase/migrations
copy .env.example .env.local
# Cole em VITE_SUPABASE_ANON_KEY a chave "anon"/"publishable" impressa pelo db:start (npx supabase status)
npm run dev               # http://localhost:5173
```
E-mails locais (link mágico): abra o Inbucket/Mailpit indicado por `npx supabase status`.

Edge Functions locais leem `supabase/functions/.env` (fora do Git). Para PDF e fotos:
```
PROJECT_PDF_ALLOWED_ORIGIN=http://localhost:5173
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
APP_NAME=Obra360   # nome do produto impresso no PDF (opcional)
PROJECT_PHOTO_ALLOWED_ORIGIN=http://localhost:5173,http://localhost:5183   # 5183 = Playwright
```
Em produção, só a origem real do app (nunca `localhost`). Função nova ou `.env` alterado: `npx supabase stop` e `start`.
A exportação de RDO usa Cloudflare Browser Rendering via `rdo-pdf`. Configure o ID da conta e o token apenas no servidor. Veja o [brief da exportação](docs/delegacao/C-02-pdf.md) para testar e publicar.

Fotos: agende `POST /functions/v1/project-photo?action=cleanup` com a service key (remove envios não concluídos há 7 dias).

## Comandos
| Comando | O que faz |
|---|---|
| `npm run lint` / `npm run typecheck` / `npm test` | ESLint, vue-tsc, Vitest |
| `npm run db:reset` | Recria o banco local aplicando todas as migrações |
| `npm run db:test` | Testes pgTAP (`supabase/tests`): sentinela de RLS, isolamento entre empresas, RPCs, imutabilidade |
| `npm run test:e2e` | Playwright (`e2e/`): fluxo offline em celular emulado. Requer `npm run db:start`; na primeira vez, `npx playwright install chromium` |
| `npm run db:types` | Regenera `src/shared/types/database.ts` a partir do schema (commitar o resultado) |

### E2E na máquina local: falhas isoladas de foto
O Playwright local sobe o Vite em modo dev (`playwright.config.ts`). O CI aquece as Edge Functions antes dos testes;
a máquina local não. Uma falha isolada em `e2e/fotos.spec.ts` que passa ao repetir costuma vir do ambiente:
- Edge runtime parado ou frio: `docker ps` mostra `supabase_edge_runtime` como `Exited`. Rode `docker start` e faça
  uma chamada à função de fotos antes da suíte.
- Docker recém-iniciado, banco `unhealthy` ou máquina carregada com outras stacks.
- Primeira visita do Vite dev depois de limpar `node_modules/.vite`, que reotimiza dependências e pode recarregar a página.

Para investigar, guarde a evidência antes da próxima rodada, porque o Playwright limpa `test-results/` a cada execução:
`npx playwright test e2e/fotos.spec.ts --repeat-each=20 --output=test-results-fotos`, depois `npx playwright show-trace`.
No CI (11/12/2026, PR #49, apenas diagnóstico), o teste `foto em 3 toques` passou 20 de 20 vezes. A 1ª rodada, fria,
enviou a foto em 1,2 s e as seguintes em cerca de 0,2 s, contra os 5 s de margem do `expect`. Não há correção de
código sem um erro reproduzido.

## Painel da plataforma (`/dev`)

Área do desenvolvedor para acompanhar uso e agir em contas (ADR-0009). Mostra só números por empresa; não dá
acesso a obras, fotos, documentos nem dados das pessoas. Ações: suspender/reativar empresa, avisos para todos os
usuários e publicação de novas versões de termos, privacidade e DPA (tudo auditado).

Para liberar seu usuário (depois de entrar uma vez pelo link de acesso), rode no SQL do banco, como dono:

```sql
insert into app.platform_admins (profile_id, note)
select id, 'responsável pela plataforma' from auth.users where email = 'seu-email@exemplo.com';
```

O painel pede segundo fator (TOTP): no primeiro acesso ao `/dev`, o app mostra o QR code para cadastrar.

## Módulo 1 — Fundação (entregue)
- **Banco** (`supabase/migrations/20261201000*_m01_*.sql`): organizações, perfis, membros (papel fixo + flags), convites de uso único
  (token só como hash, 72 h, limite 10/h), documentos legais versionados (rascunhos para revisão jurídica), aceite de termos imutável
  com hash, IP, user-agent e encadeamento (`integrity_ledger`), auditoria append-only por trigger.
- **Padrões obrigatórios para os próximos módulos** (schema `app`): `uuid_v7`, `set_updated_at`, `forbid_org_change`, `audit`,
  `prevent_change`, `forbid_change_when`, `sha256_jsonb`, `chain_append`, helpers de RLS `is_member`, `has_role`, `is_staff`, `can_manage_users`.
- **Testes**: `supabase/tests/_fixtures.inc` (Org A/B, 6 usuários) — reutilize com `\ir _fixtures.inc` e `tests.login('<usuario>')`.
- **Frontend**: login por link mágico, criação da empresa com aceite de termos/privacidade/DPA, aceite de convite, gestão de membros e convites.
- **CI**: `.github/workflows/ci.yml` (lint, tipos, Vitest, pgTAP, tipos gerados em dia).

### Pendências do módulo 1
- Envio automático do convite por e-mail (hoje o link é exibido uma vez para envio manual/WhatsApp) — Edge Function a criar.
- Textos finais de termos, privacidade e DPA (revisão por advogado; publicar nova versão em `legal_documents`).
- MFA opcional para admins (Supabase Auth) — configurar antes de produção.
- Revisão cruzada G-03 (Gemini) aplicada: migração `20261202000100_m01_fix_revisao_g03.sql`, testes em `supabase/tests/05_matriz_completa.sql`.
- Revisão de segurança do módulo 1 aplicada (B1, B2, I1–I7 com testes em `supabase/tests/04_achados_revisao.sql`). Itens adiados:
  - ADR de anonimização/retenção de dados pessoais (LGPD art. 18) — `profiles` com FK `restrict` e registros imutáveis impedem apagar `auth.users`.
    Inclui `audit_logs` (append-only): guarda o e-mail de `invitations` e IP/user-agent de `terms_acceptances` em `new_data`.
  - Exceção a `FORCE ROW LEVEL SECURITY` (funções SECURITY DEFINER do dono gravam auditoria/ledger) — registrar em ADR.
  - Equipe interna lê telefone e registro profissional de todos os membros: avaliar view que expõe só o nome a colaboradores.
  - Rate limit de `get_invitation` na borda (token de 256 bits torna força bruta inviável, mas evita abuso).
  - Hoje só existem versões RASCUNHO dos documentos legais e elas são aceitas; publicar versão final antes de produção.
  - `app.request_ip` usa `cf-connecting-ip`/`x-real-ip`/último hop do `x-forwarded-for`: revalidar com a topologia de produção.

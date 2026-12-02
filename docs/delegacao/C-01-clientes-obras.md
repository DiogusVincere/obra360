# Brief C-01 — Clientes, obras, responsabilidade técnica e documentos mínimos

**Responsável:** Codex · **Branch:** `feat/c-01-clientes-obras` · **Fatia:** 0.1a · **Depende de:** módulo 1 (Fundação) mergeado.

## Objetivo
Cadastro de clientes e obras com ART/RRT/TRT e documentos versionados, seguindo exatamente os padrões do módulo 1.

## Leia antes
`AGENTS.md`; `docs/delegacao/README.md`; modelo de domínio §2 "Clientes e obras" e "Arquivos e documentos"; backlog E2 e E3; ADR-0004 e ADR-0005; código do módulo 1 (`supabase/migrations/*fundacao*`, `supabase/tests/`, `src/features/auth`, `src/features/organizations`).

## Escopo
**Banco:** `clients`, `projects`, `project_clients`, `project_members`, `technical_responsibilities`, `documents`, `document_versions`
(e `attachments` mínimo **apenas** com `kind=document` se ainda não existir — avisar no PR; o módulo 4 completará fotos).
- Enums conforme modelo de domínio. `projects.client_visibility` com default derivado de `contract_mode` (função SQL).
- CPF/CNPJ: armazenar e expor ao frontend apenas mascarado por view/função; texto completo restrito a admin/engenheiro.
- Indicadores derivados (view `project_indicators`): sem ART/RRT de execução ativa em obra `in_progress`; alvará vencido/vence em 30 dias; lembrete de baixa em obra `completed` com ART ativa.
- Arquivar em vez de excluir: DELETE negado por RLS para obras/clientes com qualquer vínculo.
- Documentos: nova versão nunca apaga a anterior; `document_versions` imutável.

**Frontend:** `src/features/clients`, `src/features/projects`, `src/features/technical-responsibility`.
Listas paginadas, busca, arquivar, formulário de obra em seções (Identificação, Classificação, Imóvel e legal, Datas), tela de ART com upload de PDF,
alertas no painel. pt-BR, `dd/mm/aaaa`. Convite do cliente ao portal reutiliza o fluxo de convite do módulo 1.

## Fora do escopo
EAP, fotos, portal do cliente, alertas de validade de documentos (fase 2), permissões configuráveis.

## Histórias
US-04, US-05, US-06, US-07, US-08.

## Pronto quando
- Matriz RLS pgTAP (etapa 6 §2) para **todas** as tabelas novas, incluindo cliente A2 × obra A1 e colaborador não atribuído.
- Testes: default de visibilidade por modalidade; indicadores derivados (3 casos cada); DELETE de obra com histórico negado; versão de documento imutável; CPF mascarado para colaborador.
- Texto da tela de ART: "O sistema registra; a emissão e a baixa são feitas no conselho profissional."
- Lint, type-check, Vitest, pgTAP verdes, saída colada no PR.

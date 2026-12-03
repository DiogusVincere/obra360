# C-02 — RDO, recorte inicial

**[FATO]** Recorte local em `feat/c-02-rdo`. A migração `20261210000100_c02_rdo.sql` e a suíte `13_c02_rdo.sql` usam a numeração reservada ao C-02.

## Fluxo

- Um RDO por obra e data, com clima e condição de trabalho por turno. O efetivo registra função, origem e quantidade. O rascunho de uma nova data sugere o efetivo do RDO anterior.
- Administradores, engenheiros e colaboradores atribuídos consultam o RDO e salvam rascunhos. O banco permite fechamento e adendo a administradores e engenheiros. Clientes e usuários de outra empresa ficam fora desse fluxo.
- O fechamento exige a revisão conferida por quem fecha. O servidor fixa a autoria, a data e o SHA-256 da representação canônica versão 1, na trilha do ADR-0005. As entradas do RDO fechado e os adendos são imutáveis. Um adendo recebe hash e autoria próprios e mantém o hash original do RDO.
- A tela registra o histórico de campo. O responsável técnico valida o conteúdo e sua utilização. O efetivo usa contagens por função, e os adendos ficam limitados a correções do registro de obra, sem nomes de trabalhadores ou informações de saúde. A auditoria omite o texto dos adendos e o campo livre de função.

## Execução local

```sh
npx supabase db reset
npm run db:types
npm run db:test
npm run lint
npm run typecheck
npm test
npm run build
```

Abra **Diário de obra (RDO)** na ficha da obra. A rota `/org/:orgId/obras/:projectId/rdo` recebe a empresa e a obra pelo endereço e fica disponível à equipe interna.

**[FATO]** Em 03/12/2026, o reset aplicou a migração num banco local descartável. O pgTAP passou com 1.006 verificações em 10 arquivos e o Vitest com 83 testes em 10 arquivos.

O teste em navegador com viewport móvel abriu o RDO pela ficha da obra, conferiu clima e efetivo após recarregar, fechou o RDO e confirmou que o adendo preservou o SHA-256 original.

## Reversão

Em banco local descartável, use a revisão anterior em outro worktree e recrie o banco. Em ambiente com dados, reverta a publicação da interface e preserve os RDOs, os adendos e a trilha de integridade. Em banco vazio, uma migração de reversão pode remover as RPCs `public.save_daily_report_draft`, `public.close_daily_report` e `public.add_daily_report_addendum`, a função `app.rdo_close_payload`, as tabelas de adendos, entradas e RDOs nessa ordem, os três enums e as funções auxiliares `app.assert_rdo_project`, `app.rdo_guard_identity` e `app.rdo_guard_entry`.

## Pendências

- Após o Módulo 4 na `main`, integrar fotos e a fila offline. O rascunho atual grava online. A sincronização deve reconhecer reenvios já confirmados sem duplicar revisões e cobrir reconexão em E2E. Preserve o formato 1 ao verificar os hashes já gerados.
- Antes da liberação operacional, completar autoria nominal na interface, vínculo com responsabilidade técnica, equipamentos, seções remanescentes do RDO e exportação.

**Próximo passo** Retomar fotos e fila offline após o Módulo 4.

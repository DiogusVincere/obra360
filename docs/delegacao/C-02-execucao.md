# C-02 — RDO, recorte inicial

**[FATO]** Recorte local em `feat/c-02-rdo`. A migração `20261210000100_c02_rdo.sql` e a suíte `13_c02_rdo.sql` usam a numeração reservada ao C-02.

## Fluxo

- Um RDO por obra e data, com clima e condição de trabalho por turno. O efetivo registra até 200 linhas de função, origem e quantidade. O rascunho de uma nova data sugere o efetivo do RDO anterior quando houver linhas.
- Administradores, engenheiros e colaboradores atribuídos consultam o RDO e salvam rascunhos. O banco permite fechamento e adendo a administradores e engenheiros. Clientes e usuários de outra empresa ficam fora desse fluxo.
- O fechamento exige a revisão conferida, o clima dos dois turnos, motivo para turno impraticável e efetivo positivo ou a declaração de que não houve atividade. O servidor fixa autoria, data e SHA-256 da representação canônica versão 1, na trilha do ADR-0005. IP recebido pelo gateway e user-agent declarado pelo navegador ficam fora do hash do conteúdo, em prova privada retida junto ao RDO. As entradas do RDO fechado e os adendos são imutáveis. Um adendo recebe hash e autoria próprios e mantém o hash original do RDO.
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

**[FATO]** O banco local descartável aplicou as migrações sobre `41325cb`. O pgTAP passou com 1.293 verificações em 12 arquivos, sendo 243 do C-02. A suíte do C-02 verifica FORCE RLS, BYPASSRLS dos donos das RPCs e retentativas da fila.

O teste em navegador com viewport móvel abriu o RDO pela ficha da obra, conferiu clima e efetivo após recarregar, fechou o RDO e confirmou que o adendo preservou o SHA-256 original.

## Reversão

Em banco local descartável, use a revisão anterior em outro worktree e recrie o banco. Em ambiente com dados, reverta a publicação da interface e preserve os RDOs, os adendos, os recibos, as provas de fechamento e a trilha de integridade. Em banco vazio, uma migração de reversão pode remover as RPCs `public.save_daily_report_draft`, `public.close_daily_report` e `public.add_daily_report_addendum`, a função `app.rdo_close_payload`, as tabelas de recibos, provas de fechamento, adendos, entradas e RDOs nessa ordem, os três enums e as funções auxiliares `app.assert_rdo_project`, `app.rdo_guard_identity` e `app.rdo_guard_entry`.

## Pendências

- A integração offline usa a fila do Módulo 4a, que entrou na `main` em `41325cb`. Fotos aguardam o Módulo 4b. Preserve o formato 1 ao verificar os hashes já gerados.
- Antes da implantação, conferir quais cabeçalhos de IP são sobrescritos pelo gateway e validar o tratamento de dados pessoais na retenção com o controlador.
- Antes da liberação operacional, completar vínculo com responsabilidade técnica, equipamentos e seções remanescentes do RDO. A exportação fica para a etapa do [ADR-0006](../adr/0006-geracao-de-pdf.md).

## Rascunhos offline

O rascunho reaproveita o cache e a fila por usuário do Módulo 4a. `daily_report.upsert_draft` guarda o formulário e `daily_report_entry.create` identifica um salvamento que só acrescenta linhas de efetivo. As duas operações usam a mesma RPC para salvar clima e efetivo em uma transação. O recibo do `op_id` permite confirmar reenvio sem incrementar a revisão de novo. A fila mantém o aviso e a edição pendente quando o servidor fecha o RDO antes da sincronização.

```sh
npm run test:e2e -- e2e/offline-rdo.spec.ts
```

**Próximo passo** Revisar o fluxo offline no PR #6 e retomar fotos após o Módulo 4b.

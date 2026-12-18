# US-22 — RDO: equipamentos e anotações livres

**[FATO]** Recorte em `feat/us-22-rdo-equipamentos`, migração `20261220000100_us22_rdo_equipamentos.sql`, pgTAP `24_us22_rdo_equipamentos.sql`.

## O que entrou

- **Equipamentos** no RDO, na mesma tabela `daily_report_entries` com `type = 'equipment'` (descrição em `role_name`, próprio, locado ou de terceiro, quantidade inteira >= 0, até 200 linhas). O rascunho de um dia novo sugere os equipamentos do RDO da véspera, só da véspera, para o usuário confirmar, como já ocorre com o efetivo.
- **Cinco anotações livres opcionais** em `daily_reports`: `materials_note`, `visits_note`, `occurrences_note`, `pending_note`, `next_day_plan` (até 2000 caracteres, sem número no formato de CPF). Rótulos: Materiais recebidos, Visitas, Ocorrências, Pendências, Plano do dia seguinte. A auditoria omite esses textos.
- `save_daily_report_draft` ganhou, no fim e com padrão nulo, `p_equipment` e as cinco notas. `p_equipment` nulo não mexe nos equipamentos; lista substitui só as linhas `equipment`. `p_workforce` passou a substituir só as linhas `workforce`. Nota nula não altera; texto vazio limpa. Chamadas e fila antigas continuam válidas, e o digest de idempotência não muda quando os campos novos não são enviados.
- `app.rdo_close_payload` inclui `equipment` e as notas somente quando há conteúdo: o hash de RDOs já fechados continua reproduzível. `close_daily_report` passou a contar só o efetivo (`type = 'workforce'`) para exigir efetivo ou "sem atividade".
- Imutabilidade e RLS: os gatilhos e as políticas existentes já cobrem as linhas e colunas novas (sem tabela nova).

## Fora do recorte (decisão de Renan)

Obrigatoriedade de campos (por exemplo exigir equipamentos ou notas). Serviços da EAP e fotos do RDO entraram depois: ver [US-22-servicos-fotos.md](US-22-servicos-fotos.md).

## Como aplicar

```sh
npx supabase db reset
npm run db:test
npm run lint && npm run typecheck && npm test
```

## Reversão

Roteiro no cabeçalho da migração. Só vale sem RDO fechado com equipamentos ou notas, pois RDO fechado é imutável e o hash depende deles. Com dados, reverta a interface e mantenha o banco.

## Verificação

Lint, type-check e Vitest passaram localmente. O pgTAP (24, mais os ajustes de assinatura em 01 e 13) roda no CI; não foi executado neste ambiente.

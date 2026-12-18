# US-22 — RDO: serviços da EAP e fotos do dia

**[FATO]** Migração `20261226000100_us22_rdo_servicos_fotos.sql`, pgTAP `29_us22_rdo_servicos_fotos.sql`, E2E `e2e/rdo-servicos-fotos.spec.ts`. Completa a US-22 depois de [US-22-execucao.md](US-22-execucao.md) (equipamentos e anotações).

## O que entrou

- `daily_report_services`: serviço da EAP executado no dia (até 100 por RDO, um por serviço), com observação opcional de até 500 caracteres (sem número no formato de CPF). O nome do serviço é copiado do servidor quando ele entra no RDO e não muda depois, mesmo que a EAP seja renomeada.
- `daily_report_photos`: vínculo da foto do dia ao RDO (até 100, uma foto em um só RDO). A foto continua sendo um `attachments` enviado pela fila offline (`attachment.upload`); o RDO guarda só o identificador gerado no aparelho.
- `save_daily_report_draft` ganhou `p_services` e `p_photos` no fim, com padrão nulo. Nulo preserva o que está gravado; lista substitui. O digest de idempotência não muda quando os campos novos não são enviados, então a fila antiga continua válida.
- `app.rdo_close_payload` inclui `services` (id, serviço, nome, observação) e `photos` (id, SHA-256 guardado, legenda, data da captura) só quando existem: o hash dos RDOs já fechados continua reproduzível.
- Tela: seção "Serviços executados e fotos do dia". A foto sai pelo botão "Foto" da linha do serviço: toque no botão, câmera e confirmação do aparelho (3 toques). A legenda da foto é o nome do serviço.
- PDF do RDO (template v2): tabela de serviços e contagem de fotos com legenda e data. O PDF não leva imagem nem localização. As imagens ficam no sistema, e a variante de exibição nunca tem EXIF (ADR-0004).

## Decisões

- **[HIPÓTESE] a confirmar com o Renan (R7 de `perguntas-pendentes.md`):** serviços e fotos são opcionais para fechar o RDO. O fechamento confere só a consistência.
- **[RECOMENDAÇÃO]** Sem chave estrangeira para `attachments`: o rascunho e a foto sobem em ordens independentes pela fila e, com chave estrangeira, o rascunho na frente da foto ficaria preso em retentativa e travaria a foto atrás dele. Compensação no banco: gatilho que recusa foto já registrada em outra empresa ou obra, unicidade por foto e, no fechamento, exigência da foto registrada e completa na mesma empresa e obra.
- Imutabilidade: as duas tabelas usam o mesmo gatilho do efetivo (`rdo_guard_entry`): RDO fechado não aceita inserção, alteração nem exclusão. Correção é adendo.
- RLS: leitura só para a equipe interna da obra (`can_read_project_internal`); escrita só pela RPC. O cliente não lê as tabelas.

## Execução local

```sh
npx supabase db reset
npm run db:types
npm run db:test
npm run lint && npm run typecheck && npm test
npm run test:e2e -- e2e/rdo-servicos-fotos.spec.ts
```

## Reversão

Roteiro no cabeçalho da migração. Só vale sem RDO fechado com serviços ou fotos (o hash depende deles). Com dados, reverta a interface e mantenha o banco.

## Pendências

- Desvincular a foto do RDO só tira o vínculo; o anexo é evidência e fica (ADR-0004).
- Mostrar ao cliente: hoje o PDF do RDO não vai ao cliente. Se passar a ir, filtrar as fotos por `visible_to_client`.
- Serviço inativo da EAP (ou sob grupo inativo) não entra em linha nova do RDO.
- A legenda segue o caminho dos outros textos livres do RDO (payload do fechamento, hash e PDF no renderizador externo) e a mesma recusa de CPF, conferida no fechamento. Diferenças: o limite é 500 caracteres (não 2000) e a auditoria de `attachments` não a omite.
- A legenda da foto é `attachments.description` (texto livre de até 500 caracteres vindo do envio; a tela manda o nome do serviço). Entra no hash e no PDF enviado ao renderizador externo. Usar o nome do serviço do servidor tornaria o hash dependente da EAP; avaliar com o advogado se basta limitar o texto.
- Confirmar R7 com o Renan (obrigatoriedade das duas seções).
- Fotos no PDF só por contagem e legenda. Incluir a imagem exige decidir peso do arquivo e o limite de 4 MiB do HTML.
- As fotos do RDO ficam ligadas só pelo identificador; a galeria do serviço não as marca como "do RDO".
- pgTAP 29 e o E2E ainda não rodaram localmente (máquina sem memória); dependem do CI.

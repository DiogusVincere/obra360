# C-02 — Exportação de RDOs em PDF

**[FATO]** Este recorte segue o [ADR-0006](../adr/0006-geracao-de-pdf.md) e parte da main com o RDO do PR #6, incluindo a fila offline, Fotos 4b e FVS/NC 7a. Admin e engenheiro podem exportar até 31 dias pela ficha do RDO em obra habilitada para escrita. A edição reúne RDOs fechados, clima, condição de trabalho, efetivo e adendos registrados até a preparação da exportação.

## Fluxo e integridade

- `prepare_rdo_pdf` confere papel e acesso à obra e captura uma fonte imutável. Nome e código são capturados no fechamento; se o RDO ou a obra não forem encontrados, o fechamento falha com erro claro em vez de gravar a identificação vazia. RDO anterior à migração usa o identificador da obra. A fonte v1 usa a identificação registrada no fechamento do RDO de data mais recente no período que a tenha, de modo que um RDO legado não apaga o nome da obra, e exclui IP e agente do navegador. Cotas por hora, com erro P0429 e resposta 429, sempre por pessoa dentro da empresa (quem atua em duas empresas não é bloqueado numa pela outra) e por empresa: 120 preparações por pessoa e 600 por empresa; 30 renderizações por pessoa e 120 por empresa, ao conceder a reserva; 20 exportações novas por pessoa e 60 por empresa. A cota de preparações é lida sem lock antes de montar a fonte e conferida de novo sob os advisory locks (empresa; pessoa+empresa), que só são tomados depois da montagem pesada. Reabrir uma fonte já exportada não conta como exportação nova. As preparações ficam em `app.daily_report_pdf_attempts`; só no caminho de sucesso, `prepare_rdo_pdf` apaga até 500 linhas da própria empresa com mais de 2 horas, então a tabela não cresce sem fim e não depende de pg_cron. Empresa que para de exportar guarda no máximo as linhas da última janela até a próxima exportação ou a exclusão da empresa (pendência menor).
- A exportação consulta os registros fechados no servidor. A fila offline e a revisão usada no fechamento continuam no fluxo do RDO. A Edge Function `rdo-pdf` valida o JWT e usa `PdfRenderer` com Cloudflare Browser Rendering. O template versionado (v2 para PDFs novos; v1 congelado) usa Barlow 400 e 700 empacotada com licença SIL OFL, `pt-BR` e horário de Brasília. Cada página traz identificador da exportação e data do servidor. O PDF imprime o aviso do ADR-0006: não é assinatura qualificada (ICP-Brasil), carimbo de tempo oficial (RFC 3161), laudo, nem substituto de ART/RRT/TRT, e o conteúdo técnico e sua validação continuam com o responsável técnico.
- `org-files` guarda o PDF em `org/<empresa>/project/<obra>/rdo/<exportação>/display`, sem sobrescrita. O servidor calcula o SHA-256 dos bytes do Storage e `finalize_rdo_pdf` fecha o vínculo imutável por RPC e insere o hash no ledger. O objeto do PDF tem proteção contra alteração ou exclusão no bucket desde o upload. O registro de arquivo fica em tabelas privadas de acesso exclusivo por RPC de serviço.
- A mesma fonte reutiliza a exportação. Uma reserva de geração de dois minutos evita chamadas simultâneas ao renderizador. Se a geração, a gravação ou o vínculo falham, a função libera a reserva por `release_rdo_pdf` com o token recebido na preparação (só o pedido dono apaga a própria reserva) e a retentativa não espera os dois minutos. Um período aceita até 200 adendos e 100 mil caracteres de adendos, conferidos sobre a fonte congelada. A fonte inteira tem teto de 2 MiB e o HTML enviado ao renderizador tem teto de 4 MiB. Acima disso, o usuário recebe pedido para escolher um período menor. Se a gravação no bucket já ocorreu, uma retentativa lê o objeto existente e conclui o vínculo. Um adendo posterior produz outra fonte e outro arquivo. Um PDF já vinculado só ganha novo link, sem refazer o vínculo nem o ledger. O link assinado de download interno vale cinco minutos e dá acesso a quem o possuir durante esse prazo; a tela avisa a validade e, com o link vencido, gera um novo para o mesmo período em vez de abrir o erro do Storage.

## Execução

1. Configure os valores conforme o exemplo de `supabase/functions/.env` no [README](../../README.md). Em produção, configure-os nos segredos das Edge Functions. O token da Cloudflare precisa de permissão de edição de Browser Rendering na conta usada. [API de PDF da Cloudflare](https://developers.cloudflare.com/api/typescript/resources/browser_rendering/subresources/pdf/methods/create/)
2. Aplique `20261214000200_c02_rdo_pdf.sql` e publique com `npx supabase functions deploy rdo-pdf`. A fonte WOFF2 acompanha o bundle TypeScript, com licença OFL.
3. Como admin ou engenheiro online, abra **Exportar RDOs em PDF** na tela do RDO. Informe até 31 dias com pelo menos um RDO fechado, gere e clique em **Baixar PDF**. Compare o SHA-256 exibido com o arquivo baixado. Valide o rodapé em todas as páginas e confirme que um adendo posterior gera outro PDF.

```sh
npm run lint
npm run typecheck
npx vitest run
npm run db:reset
npm run db:test
npm run db:types
deno check --no-lock supabase/functions/rdo-pdf/index.ts
```

A fixture `supabase/tests/17_c02_rdo_pdf.sql` cobre isolamento, compatibilidade com fechamentos antigos, revisão da fila, idempotência e integridade. O Vitest usa renderer falso para o template e simula o transporte no teste do adaptador. As fotos e os registros FVS/NC seguem seus próprios fluxos. Este PDF usa o conteúdo textual do RDO fechado e seus adendos. O vínculo com ART/RRT/TRT segue pendente no [recorte do RDO](C-02-execucao.md).

## Reversão

Desabilite a rota de exportação e remova o componente da interface. Em ambiente com dados, preserve as tabelas privadas, os objetos e o ledger pelo prazo do ADR-0004. Em banco descartável, a reversão de schema pode ser feita em uma migração nova. Remova as RPCs `public.prepare_rdo_pdf(uuid, uuid, uuid, date, date)`, `public.finalize_rdo_pdf(uuid, uuid, uuid, uuid, bigint, text, uuid)` e `public.release_rdo_pdf(uuid, uuid, uuid, uuid, uuid)`. Remova o trigger `protect_rdo_pdf_objects` de `storage.objects` e a função `app.protect_rdo_pdf_objects()`. Remova o trigger `capture_project_identity` de `app.daily_report_closure_proofs` e a função `app.capture_rdo_pdf_project_identity()`. Remova `app.daily_report_pdf_attempts`, `app.daily_report_pdf_leases`, `app.daily_report_exports` e `app.daily_report_pdf_files` nessa ordem, depois `app.guard_daily_report_export()`, `app.rdo_pdf_max_source_bytes()` e as colunas `project_name` e `project_code` de `app.daily_report_closure_proofs`.

**Pendências** Configure os segredos e valide a renderização real. O HTML renderizado pela Cloudflare contém nome da obra, nomes de autores e textos do RDO e dos adendos. Valide com o advogado o DPA, o suboperador e a transferência internacional antes de enviar dados reais. A retenção interna do arquivo segue o ADR-0004, pelo prazo mínimo de cinco anos após a entrega.

Pendências da revisão do PR #12:
- Validar com o jurídico e com o responsável técnico o aviso impresso no PDF, em especial a frase "O fechamento do RDO no sistema é assinatura eletrônica simples".
- Obra cancelada ou arquivada recusa preparar, finalizar e liberar, inclusive para reabrir ou baixar um PDF já finalizado. Decidir, à luz do ADR-0004, se o download de exportações finalizadas deve continuar aberto nessas obras.
- Preparação recusada com 23514 (sem RDO fechado, teto de adendos ou de conteúdo) não entra na cota de preparações. O erro desfaz a transação da RPC, inclusive o registro da tentativa, e gravá-lo exigiria transação autônoma ou registro fora da RPC (na Edge Function). A pré-checagem barata e o teto limitam o custo desses casos.

Pendências da revisão de textos (template v2, ADR-0006 adendo de 11/12/2026):
- Empresa e responsável técnico (nome, registro CREA/CAU) não existem na fonte congelada; exigem nova versão da fonte (migração nova) antes de entrar no PDF.
- Validar com o jurídico o texto da Lei nº 14.063/2020 no aviso.

**Próximo passo** Rode pgTAP e gere um PDF com dados DEMONSTRATIVOS no ambiente de teste.

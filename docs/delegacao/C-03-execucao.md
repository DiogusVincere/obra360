# Relatórios PDF e ciência do cliente

## Implantação

1. Aplique a migração `20261223000100_c03_relatorios_ciencia.sql` e depois `20261223000200_c03_exportacao.sql`, após a base do RDO, do portal e da exportação (C-04).
2. Configure `PROJECT_PDF_ALLOWED_ORIGIN`, `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_API_TOKEN` como no C-02.
3. Publique com `npx supabase functions deploy report-pdf --no-verify-jwt`. O acesso por link é público. A função valida o JWT no Auth para os comandos de geração e abertura autenticada.
4. Sirva `/relatorio` pela SPA. O token viaja no fragmento da URL e segue no corpo do pedido à função. A URL assinada do arquivo expira em até 30 segundos no compartilhamento e em 60 segundos no acesso autenticado.
5. Para imprimir logotipo, configure `organizations.settings.report_logo_key` com a chave de um PNG, JPEG ou WebP em `org-files/org/<organization_id>/branding/`. Use uma nova chave para cada versão do logotipo. O Storage precisa fornecer a ETag do arquivo. A configuração de logotipo do portal permanece em `organizations.logo_path`.

Gere em **Obra → Relatórios PDF**. Marque **Publicar no portal e permitir compartilhamento** para liberar o relatório finalizado aos clientes vinculados. Crie um link para compartilhar por WhatsApp. O token é exibido somente na emissão. Cada link permite até 30 resoluções por minuto. A revogação impede novas resoluções, e URLs de armazenamento já emitidas expiram no prazo acima. O contador mede resoluções, inclusive quando o destinatário fecha a tela antes de abrir o PDF.

O relatório usa o último retrato de progresso publicado até o fim do período, etapas habilitadas para o cliente e fotos de exibição visíveis ao cliente no intervalo. O período semanal aceita até sete dias e os demais até 31. Se o limite de fotos ou do PDF for excedido, selecione um intervalo menor. A validação técnica do conteúdo cabe ao responsável técnico.

Na visão geral do portal, o cliente vinculado abre o PDF publicado. Na linha do tempo, o texto da atualização já está visível. Com `can_acknowledge`, o cliente registra ciência da versão exibida. O registro vincula o conteúdo, o usuário e o carimbo do servidor.

Para retirar do portal um relatório publicado por engano, use **Retirar do portal** (gestor). O cliente e os links deixam de ver o PDF. O snapshot, o PDF e as ciências já registradas ficam guardados. A retirada não pode ser desfeita: para corrigir, gere um novo relatório. A equipe interna continua abrindo o PDF, inclusive com a obra arquivada, por causa da retenção de evidências.

## Verificação

Execute `npm run lint`, `npm run typecheck` e `npx vitest run`. Em uma base de teste com as migrações aplicadas, execute o pgTAP `supabase/tests/19_c03_relatorios_ciencia.sql`. Teste no portal a publicação, abertura, ciência e revogação com contas de demonstração.

## Reversão

Em produção, desabilite a função e retire os pontos de entrada da interface para interromper novos registros. Preserve os snapshots, os PDFs, os links, as ciências e a trilha.

Em uma base descartável, restaure o backup anterior à migração. Para desmontagem seletiva nessa base, remova primeiro o trigger `protect_c03_report_object` de `storage.objects` e as onze RPCs públicas que a migração lista no fim (inclui `withdraw_report`). Remova as tabelas na ordem `app.report_pdf_leases`, `public.customer_acknowledgments`, `public.shared_links`, `public.report_snapshots` e, por último, os helpers `app.c03_*`. Use a API do Storage para limpar os objetos descartáveis criados em `org/<org>/project/<obra>/reports/`.

## Revisão C-03-V (verificação)

Saídas na stack local m04, com esta migração aplicada:
- `supabase db reset` e `supabase test db`: Result PASS (18 arquivos).
- `npm run lint`: sem problemas. `npm run typecheck`: 0 erros.
- `npx vitest run --maxWorkers=1`: 191 testes passaram (o teste de texto do PDF foi atualizado).
- `npx playwright test e2e/portal-cliente.spec.ts`: 5 passaram, inclusive "ciência: só cliente com permissão vê o botão e registra a ciência da atualização".

Correções aplicadas a partir dos revisores:
- Migração: `case` final de linha entre parênteses (a CLI do Supabase dividia a função ali). Índice de `customer_acknowledgments` iniciando por `organization_id`.
- RLS: retirada do portal (`withdrawn_at`, `withdrawn_by`, `withdraw_report`) filtrada em portal, PDF, link e ciência. O PDF armazenado fica imutável só depois de finalizado. A equipe interna abre o PDF de obra arquivada. Uma guarda em `shared_links` impede apagar o link, mudar a validade ou desfazer a revogação. A data de publicação da atualização é comparada em milissegundos.
- LGPD: a ciência exige obra e empresa ativas. O 409 da função não repassa a mensagem crua do banco. `/relatorio` tira o token da URL e pede `noindex`. O aviso de assinatura eletrônica simples cita o registro de IP e navegador.
- Engenharia civil: os textos do PDF e da ciência dizem que não são laudo, medição, aceite nem substituto de ART, RRT ou TRT. As seções do PDF e as mensagens de erro foram revisadas.

## Pendências

- [HIPÓTESE] Definição de "validado" no PDF: confirmar com o RT (Renan).
- [RECOMENDAÇÃO] Validar com advogado: base legal e prazo de retenção de IP e user-agent; texto da assinatura eletrônica simples; anonimização em registro imutável.
- IP e user-agent: falta ADR de finalidade e prazo e uma exportação restrita ao admin e auditada. Considerar truncar o IP.
- O PDF e o link mostram o nome de todos os clientes da obra: decidir com o produto se omite ou se o gestor escolhe.
- `finalize_report_pdf` confia no hash enviado pela função. A função relê o objeto armazenado e calcula o hash, mas o banco não confere eTag ou versão. Quando houver duas gerações concorrentes com reserva expirada, gravar a eTag.
- Faltam: rate limit por IP para token inválido em `shared` (só por link hoje); leitura da trilha de ciência pelo engenheiro (hoje só admin); confirmar que `cf-connecting-ip` não é forjável em produção.
- Ainda não há E2E da ciência de relatório PDF, porque depende do renderizador Cloudflare. A ciência da atualização está coberta.

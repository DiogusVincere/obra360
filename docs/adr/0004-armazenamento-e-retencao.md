# ADR-0004 — Armazenamento de arquivos e política de retenção

**Status:** Aceito (01/12/2026) · **Data:** 01/12/2026

## Contexto
Fotos são a maior massa de dados e o principal ativo probatório. Retenção mínima de 5 anos após entrega
(CC art. 618; garantia). Renan preocupado com custo.

## Decisão
1. **Supabase Storage**, bucket privado `org-files`, chave `org/{organization_id}/project/{project_id}/{attachment_id}/{variant}`.
   Acesso só por URL assinada curta (ex.: 5 min) emitida após checagem RLS da linha em `attachments`.
2. **Variantes por foto:**
   - `display`: lado maior 1920 px, WebP/JPEG q≈0,75, **sem EXIF de GPS** — usada por todos, inclusive cliente.
   - `thumb`: ~320 px.
   - `original`: **preservada somente** quando `is_hidden_work=true` ou vinculada a FVS/NC, com acesso restrito (admin/engenheiro).
   - `sha256_original` calculado **no aparelho antes da compressão**, sempre gravado (mesmo sem guardar o original), mais `sha256_stored`.
3. **Interface `StorageProvider`** (`put`, `getSignedUrl`, `delete`, `copy`), implementação Supabase no MVP; R2/S3 depois.
4. **Ciclo de retenção:** obra ativa → em garantia (≥ 5 anos após `handover_on`) → arquivo frio opcional (fase 2: mover para R2)
   → eliminação **só** após exportação entregue ao tenant e prazo documentado. Sem exclusão física de evidência no MVP.
5. **Limpeza:** job diário remove uploads `pending` > 7 dias sem confirmação e objetos órfãos (sem linha em `attachments`).
6. Validação: tipo real do arquivo (magic bytes), limite 15 MB por arquivo enviado, só imagens e PDF no MVP.

## Alternativas
| Opção | Prós | Contras |
|---|---|---|
| **Supabase Storage + variantes** | Integrado à RLS/Auth; simples. | Egress cobrado acima da cota. |
| Cloudflare R2 desde o início | Sem egress; barato por GB. | Mais uma integração/assinatura de URL fora do Supabase; desnecessário no volume do MVP. |
| Guardar sempre o original | Máximo valor probatório. | ~3–5× volume. Desproporcional para fotos comuns. |
| Nunca guardar o original | Mínimo custo. | Enfraquece prova em serviços ocultos. |

## Consequências e estimativa
Premissa P5: 10 obras/ano × 150 fotos/mês × ~0,5 MB ≈ 9–10 GB/ano (+~20% de originais de ocultos) → **~60 GB em 5 anos**.
Tende a caber nas cotas do plano Pro nos primeiros anos; o custo dominante é a **mensalidade base**, não o volume.
**Recalcular com dados reais após 8 semanas de uso. Conferir cotas e preços na data.**

## Notas de implementação (módulo 4b, 03/12/2026)
Não mudam a decisão; registram escolhas de detalhe.
- Fotos em `public.attachments` (`kind = 'photo'`), por migração nova (`20261209000100`), como mudança solicitada ao C-01.
  Vínculo ao serviço em `attachment_links`; GPS em `attachment_locations` (só admin/engenheiro leem; fora da auditoria).
- Variantes geradas no aparelho por canvas (sem EXIF): `display` (lado maior até 1920 px, até 6 MB) e `thumb`
  (até 320 px, até 512 KB). Original da câmera (até 15 MB) só para serviço oculto; abre só para admin/engenheiro.
- Hash: `sha256_original` calculado no aparelho antes da compressão. O servidor só confere esse hash quando recebe o
  original (serviço oculto); nas demais fotos é **valor declarado pelo aparelho**, não prova verificada pelo servidor.
  `sha256_stored` (da `display`) é calculado no servidor.
- Única porta de escrita: Edge Function `project-photo`. Ordem: login → reserva (permissão, obra aberta, cota de 300
  envios/h por pessoa e 1.500/h por empresa, trava de 10 min por foto) → leitura do corpo → validação → upload → registro.
  A cota conta tentativas, inclusive envios depois recusados. A trava impede que um reenvio simultâneo sobrescreva
  arquivos de foto já registrada; pedido que falha libera a trava.
- Metadados: o servidor aceita só uma **lista de permitidos** de segmentos (JPEG: SOFn, DHT, DQT, DRI, SOS, APP0 JFIF,
  APP2 ICC, APP14 Adobe; WebP: VP8/VP8L/VP8X/ALPH/ANIM/ANMF/ICCP) e recusa bytes depois do fim da imagem.
- URL assinada de 5 min. Um link já emitido continua válido até expirar, mesmo se a foto for despublicada.
- Limpeza: `POST project-photo?action=cleanup` com a service key remove objetos de reservas não concluídas há 7 dias.
  Agendar em produção (cron).
- No aparelho **[RECOMENDAÇÃO, validar com advogado]**: display, thumb, original de serviço oculto (com EXIF/GPS) e
  coordenadas ficam no IndexedDB, sem cifra, até o envio. Saem ao enviar ou descartar. Pendente: prazo máximo no
  aparelho (TTL com aviso) e finalidade/retenção da localização de quem fotografou.
- Hora e GPS enviados pelo aparelho também são **valores declarados**: o servidor não cruza com os bytes do original.
- O aparelho confere as variantes com a mesma lista de permitidos antes de pôr a foto na fila: um navegador que grave
  metadados no JPEG do canvas falha na hora, com mensagem, em vez de ter a foto recusada depois.
- Aparelho compartilhado: sair mantém a fila (com original e GPS) no IndexedDB; a tela avisa antes de sair.
- Publicar exige obra aberta; retirar do cliente vale sempre (inclusive em obra cancelada).
- Reserva com mais de 7 dias é reciclada no próximo envio (o upload regrava os mesmos caminhos): a foto não depende de
  a limpeza estar agendada para subir. Limpeza em andamento responde "tente mais tarde" (503) e a foto fica na fila.
- Cota soma tentativas por hora (reserva nova ou retomada); o contador da reserva recomeça após 1 hora sem tentativa.
- Risco aceito: quem pode enviar em alguma obra consegue saber se um id de foto já existe (uuid escolhido pelo
  próprio aparelho, sem conteúdo exposto).
- A trava tem dono (token gerado por pedido na Edge Function): só quem a tomou a libera; o registro a encerra.
- Evidência no storage: gatilho em `storage.objects` recusa apagar ou substituir (nome, bucket, versão, metadados)
  arquivo de foto registrada, inclusive pela service role. A limpeza só remove arquivos de envio não concluído.
  Pendente: caminho controlado (ADR futuro) para encerramento de tenant e descarte após o prazo de retenção.
- Cliente: não lê as tabelas `attachments`/`attachment_links` (policy do C-01, só equipe). Recebe fotos publicadas só
  por `list_service_photos` (autor, "serviço oculto" e "tem original" vêm nulos) e `photo_object_key` (original
  responde nulo, igual a foto inexistente): nada revela que existe um original. Descrição e local continuam visíveis
  na foto publicada; decisão de produto pendente se devem ficar internos.
- Cota de URL assinada: pendente, fica para o C-03 junto do ADR-0006 (PDF).

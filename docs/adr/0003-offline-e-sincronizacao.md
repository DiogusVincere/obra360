# ADR-0003 — Estratégia offline e de sincronização

**Status:** Aceito (01/12/2026) · **Data:** 01/12/2026

## Contexto
Canteiro com sinal intermitente; celulares Android de entrada; dev solo. Fotos nunca podem se perder.
Registros críticos precisam de hora do servidor e hash gerado no servidor.

## Decisão
**Fila própria (outbox) em IndexedDB, via Dexie**, com modelo predominantemente append-only:

- **Leitura offline:** cache das obras atribuídas (dados de obra, EAP, serviços, modelos de FVS publicados, RDO em rascunho),
  atualizado a cada abertura com sinal. Fotos remotas não são cacheadas (só miniaturas recentes).
- **Escrita offline (outbox):** cada operação = `{op_id uuid v7, type, payload, created_at_device, attempts}`.
  Tipos do MVP: `progress_entry.create`, `service.status_change`, `attachment.upload`, `daily_report.upsert_draft`,
  `daily_report_entry.create`, `inspection.save_draft`, `nonconformity.create`.
- **Servidor:** RPCs idempotentes (`insert … on conflict (id) do nothing`), validando permissão e transições via RLS/funções.
- **Fotos:** blob comprimido + miniatura + hash do original salvos no IndexedDB antes de qualquer envio; upload em partes
  (TUS/resumable do Supabase Storage — conferir), depois `attachment.confirm`.
- **Ações que exigem conexão:** fechar RDO, aprovar/reprovar FVS, publicar ao cliente, ciência do cliente
  (carimbo e hash no servidor). A UI deixa preparado offline e pede conexão para "assinar".
- **Conflitos:** campos simples → último a escrever vence, com auditoria; registros de campo → append-only;
  documento fechado → rejeita e converte em adendo/novo rascunho com aviso.
- **Gatilhos de sync:** ao abrir/retomar app, evento `online`, intervalo com backoff exponencial (máx. 5 min).
  Não depender de Background Sync API (não suportada no iOS).
- `navigator.storage.persist()` solicitado na instalação; alerta se houver pendências > 24 h.
- Indicadores: salvo no aparelho · enviando · enviado · erro (com "tentar de novo").

## Alternativas
| Opção | Prós | Contras |
|---|---|---|
| **Fila própria + Dexie** | Simples, sob controle, custo zero, cabe no modelo append-only. | Código próprio de sync a manter; sem sync de leitura incremental sofisticado. |
| PowerSync | Sync Postgres↔SQLite robusto, regras de sync. | Serviço pago adicional, mais uma peça; curva de aprendizado. [conferir preço] |
| ElectricSQL / RxDB replication | Sync bidirecional. | Maturidade/complexidade para dev solo; conflito com RLS a avaliar. |
| Sem offline (só fila de fotos) | Muito mais simples. | Viola requisito de RDO/FVS em campo. Fallback se Renan confirmar bom sinal (P4). |

## Consequências
- (+) Fotos e rascunhos nunca dependem de sinal; servidor continua fonte da verdade.
- (−) Edição concorrente do mesmo rascunho de RDO por duas pessoas: último vence por campo; entradas (efetivo, serviços) somam.
- Reavaliar PowerSync se a leitura offline crescer (fase 2: medição, FVM).

## Custo
Zero de infraestrutura adicional. Custo é de desenvolvimento/teste (maior risco técnico do MVP).

## Notas de implementação (módulo 4a, 03/12/2026)
Não mudam a decisão; registram escolhas de detalhe.
- Fila e cache em `src/features/offline/` (Dexie). Envio em ordem de criação: nada passa na frente de um envio pendente.
  Recusa do servidor com o usuário na tela sai da fila e mostra o erro; recusa em segundo plano fica como "erro"
  (tentar de novo / descartar).
- Mudança de status idempotente: `change_service_status(..., p_client_op_id)` e `status_history.client_op_id`
  (migração `20261208000100`).
- Aparelho compartilhado: fila e cache por `user_id`; pendência de uma pessoa nunca é enviada com a sessão de outra.
- Retenção no aparelho **[RECOMENDAÇÃO, validar com advogado]**: cache de leitura vale 30 dias e é apagado ao sair
  ou quando a sessão termina; a fila pendente fica até ser enviada (é dado de trabalho ainda não entregue) e sair com
  pendências pede confirmação. IndexedDB não é cifrado: risco aceito no MVP, mitigado por prazo e limpeza.
- `navigator.storage.persist()` é pedido na abertura do app; se negado, a tela avisa quando houver pendências.

## Notas de implementação (OFFLINE-02, 10/12/2026)
Não mudam a decisão; registram um detalhe de leitura sem rede.
- **[FATO]** O postgrest-js 2.120 refaz sozinho as leituras `GET` com erro de rede ou status 503/520: 3 novas
  tentativas, com esperas de 1 s, 2 s e 4 s. RPC (`POST`), escritas e Edge Functions não são refeitas.
- **Leituras com plano B no cache do aparelho** (`cachedRead`: EAP e RDO) usam `.retry(false)`. Sem resposta do
  servidor, falham na hora e a tela mostra a cópia do aparelho, em vez de esperar ~7 s. Com o aparelho sabidamente
  sem rede (`navigator.onLine` falso), o `cachedRead` nem chama o servidor. Fotos do serviço, qualidade e portal
  não têm cópia no aparelho e mantêm o comportamento padrão.
- **A fila não muda.** Os envios são RPC e Edge Function, que não são refeitos pelo postgrest-js, e o ritmo das
  tentativas continua sendo o backoff da própria fila (1 s, 2 s, 4 s… até 5 min). Isso evita duas camadas de
  tentativa sobre o mesmo envio.
- Leitura nova com cópia no aparelho deve seguir a mesma regra: `.retry(false)` em cada consulta `GET` do fetcher
  do `cachedRead`. O E2E `e2e/offline-rapido.spec.ts` exige a cópia na tela em menos de 2 s.
- **Conexão pendurada** (Wi-Fi sem internet, rede que descarta pacotes): com cópia no aparelho, o `cachedRead` usa
  a cópia depois de `CACHE_READ_TIMEOUT_MS` (2,5 s). A leitura segue em segundo plano e, se responder, atualiza a
  cópia. Sem cópia, a tela continua esperando a rede, porque no 4G lento a resposta ainda pode chegar.
- **Portal cativo:**
  - com HTTPS, o redirecionamento para a página do portal falha como erro de rede e cai na cópia;
  - 511 e outros 5xx do gateway também caem na cópia.
- **Resposta do servidor que não é falha de rede** (401, 403, recusa da RLS): nunca cai na cópia, e a cópia daquela
  tela é apagada. Permissão revogada não continua valendo offline.
- **`navigator.onLine` falso por engano** (VPN, WebView): o aviso de cópia na EAP e no RDO tem "Tentar de novo",
  que vai ao servidor ignorando o `navigator.onLine`.

## Nota de implementação (OFFLINE-03, 18/12/2026)

- Quando o servidor não responde, a tela inicial, o painel da empresa e a página da obra listam as obras que abrem com a cópia do
  aparelho. A lista é montada a partir das cópias do RDO e da EAP que já existiam: nada novo é guardado, e o aparelho do cliente
  continua sem banco local.
- Recusa do servidor (401, 403) não mostra a lista.
- Perda de acesso: com a lista de empresas respondida, a tela inicial pergunta ao servidor quais das obras com cópia ainda abrem
  e apaga as cópias das outras, sem tocar na fila de envios. Vale para quem saiu da obra ou da empresa, virou cliente ou teve a
  empresa suspensa. Falha ou dúvida na consulta não apaga nada.
- Limite que resta: aparelho que não abre mais o app com rede mantém a cópia por até 30 dias.

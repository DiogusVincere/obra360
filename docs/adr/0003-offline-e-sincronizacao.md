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

## Decisão do produto: sem rede e com o login vencido, só leitura (dezembro/2026)
**[FATO]** Decidido pelo usuário (produto): "sem rede e login vencido: só leitura".
- Quando o aparelho está sem rede **e** a sessão está vencida (o refresh falha por falta de rede), o app não manda para
  `/entrar`: mostra a cópia do aparelho do último usuário, só para leitura, com uma faixa persistente (`role="status"`).
- Só vale se (a) a sessão vencida ainda está guardada no aparelho e (b) **todo** o cache de leitura pertence ao uid dessa
  sessão. Sem sessão guardada (logout explícito), cache vazio, de outra conta ou misto: vai para `/entrar` como antes.
  O logout explícito continua apagando sessão e cache, inclusive sem rede.
- Nenhuma gravação nova entra na fila e nada é enviado ou apagado enquanto o modo vale (a fila pendente fica intacta).
  Decisão: **bloquear** gravações, em vez de enfileirá-las no uid congelado (mais simples e sem risco de uid errado).
  Botões de gravação (progresso, status, foto, RDO, FVS, NC) ficam desabilitados.
- Rede de volta (evento `online`, volta ao primeiro plano ou sondagem a cada 10 s): renova a sessão. Mesmo usuário: sai do
  modo, recarrega a tela e a fila volta a ser enviada. Token recusado ou revogado (com rede): `/entrar` limpo
  (`loginRedirect`, sem query nem token). A resposta definitiva (401/403) sempre vence. Portal do cliente fora do escopo.
- Implementação: `src/features/offline/readOnlyMode.ts` (flag `readOnlyOffline`, decisão e recuperação), guard em
  `src/features/auth/guard.ts`, faixa `ReadOnlyBanner.vue`. O `cachedRead` não muda.
- Custo/limite: o supabase-js guarda a falha do refresh por 60 s; a saída do modo pode levar até esse tempo. Token vencido
  sem rede não trava a abertura: após 3 s o app segue como "sem rede" (o supabase-js tentaria ~25 s).
- **[FATO]** Decidido pelo usuário (produto) em 12/12/2026: com rede lenta, a cópia só para leitura aparece aos 3 s, antes
  da resposta do servidor, com a faixa "Verificando conexão…". Isso vale inclusive para quem teve o acesso revogado: a
  cópia fica visível, sem poder gravar, até a recusa do servidor chegar; então o app vai para `/entrar`.
- Endurecimento (revisão do #52): a cópia só abre até 7 dias depois do `expires_at` (`READ_ONLY_MAX_AGE_MS`); a sessão
  guardada precisa ter tokens, `expires_at` e `sub` do JWT igual ao `user.id`; registro de cache sem dono recusa o modo;
  resposta definitiva de autenticação (401/403, token recusado) vence sempre, mesmo com `navigator.onLine` falso.
  Barreira central de gravação: `guardedFetch` recusa tudo que não seja GET/HEAD (exceto `/auth/v1/token`) com erro de
  rede; `cachedRead` não grava no cache. O modo só termina no recarregamento (no máximo um por aba a cada 2 min, para
  não haver laço com rede lenta ou relógio errado) ou na troca de identidade; até lá as gravações ficam bloqueadas.
  "Sair" em qualquer modo apaga sessão guardada e cópia e, em modo só leitura, recarrega em `/entrar`; sem rede o
  refresh token continua válido no servidor até expirar (a tela não avisa isso).
- Sair em modo só leitura é imediato (sem esperar o supabase-js; revogação no servidor descartada); cachedRead no modo lê só a cópia ou lança NoLocalCopyError; Qualidade mostra aviso de sem cópia. No RDO dá para trocar de dia: o dia sem cópia mostra o aviso, sem formulário.
- Segunda revisão de segurança (#52): o prazo de "vencido" vem do `exp` do próprio JWT; `expires_at` divergente do `exp`,
  ou relógio antes do `iat`, recusa o modo. Abertura sem confirmação do servidor com JWT vencido trava as gravações
  (`writesBlocked`) até chegar um token novo válido, também fora do modo. O prazo de 7 dias vale com a aba aberta (timer e
  `visibilitychange`). "Sair" avisa as outras abas por `BroadcastChannel`. Sem cópia utilizável, o refresh
  lento é esperado quando há rede, para não mandar a `/entrar` quem ainda tem sessão,
  por no máximo 15 s; se a renovação der certo depois disso, a pessoa volta ao endereço que abriu. Token novo vindo do servidor solta a
  trava mesmo com o relógio do aparelho adiantado. Passados os 7 dias, abrir o app sem sessão apaga a cópia.
  **Limite conhecido:** voltar a data do aparelho (sem passar do `iat` do JWT) reabre a cópia. "Tentar de novo" e "Descartar" ficam desabilitados e barrados.
  **Limite aceito para o piloto:** com duas abas abertas, depois de a pessoa entrar de novo em uma, a outra pode abrir o início da empresa em vez da tela em que estava.

## Nota de implementação (OFFLINE-03, 18/12/2026)

- Quando o servidor não responde, a tela inicial, o painel da empresa e a página da obra listam as obras que abrem com a cópia do
  aparelho. A lista é montada a partir das cópias do RDO e da EAP que já existiam: nada novo é guardado, e o aparelho do cliente
  continua sem banco local.
- Recusa do servidor (401, 403) não mostra a lista.
- Perda de acesso: com a lista de empresas respondida, a tela inicial pergunta ao servidor quais das obras com cópia ainda abrem
  e apaga as cópias das outras, sem tocar na fila de envios. Vale para quem saiu da obra ou da empresa, virou cliente ou teve a
  empresa suspensa. Falha ou dúvida na consulta não apaga nada.
- Limite que resta: aparelho que não abre mais o app com rede mantém a cópia por até 30 dias.
- Limite aceito para o piloto: a marca de obra perdida vale só para a aba que limpou. Se a EAP dessa obra estiver carregando em
  outra aba, a resposta atrasada regrava a árvore (`wbs-tree`); sem `wbs-access` a obra não aparece na lista, e a próxima
  abertura da tela inicial com rede apaga a cópia.
- Com o login vencido e sem rede (seção acima), a lista aparece logo, sem consultar o servidor, só com as cópias do dono da
  sessão guardada.

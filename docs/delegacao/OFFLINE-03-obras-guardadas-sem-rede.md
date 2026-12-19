# OFFLINE-03 — Abrir sem internet as obras guardadas no aparelho

**Responsável:** Claude · **Revisão:** G-03, `revisor-lgpd-seguranca` e `revisor-engenharia-civil` (textos da tela)
**Branch:** `feat/offline-03-obras-guardadas` · **Quando:** antes do piloto, depois do #44 e do #76.
**Depende também de:** #39, sem o qual o app fechado não abre sem rede, e do #79, que só liga a fila
offline depois de saber que a pessoa é da equipe. Com o #52, ver "Login vencido".

**Entrega em dois PRs, depois do #52:** PR A, a lista e a visão mínima na página da obra (B1, B2, B3, B5 a B9); PR B, a limpeza
por perda de acesso (B4, B4a e B4b).

## Decisões de 18/12/2026 e ajustes da construção
- **Pergunta 1:** a lista não mostra o nome da empresa no piloto. **Pergunta 2:** com a empresa suspensa, a cópia sai do aparelho.
- **Chave nova desde o plano:** `rdo:services:<empresa>:<obra>` (US-22, lista de serviços do RDO). Ela tem o mesmo número de
  trechos da chave do dia, então a limpeza do PR B separa as duas pelo segundo trecho, e não só pela contagem. Não entra na lista.
- **Lugar da tela:** `src/features/offline/SavedProjects.vue`, e não `src/app/`, porque a página da obra também usa.
- **Constante:** o `names.ts` não existe mais; `CACHE_READ_TIMEOUT_MS` foi para o `rawDb.ts`, que não carrega o Dexie.
- **Árvore da EAP:** a lista lê a árvore para saber a validade e a data da cópia dela, que as chaves não trazem.
- **Demora sem cópias:** com mais de 2,5 s e nada guardado, a tela continua em "Carregando", com "Tentar novamente". A frase
  "Nenhuma obra guardada" só aparece depois da falha, para não alarmar quem só está com a rede lenta, inclusive o cliente.
- **Sem nova tentativa automática:** só a tela inicial e o painel da empresa pedem `.retry(false)`, por parâmetro de
  `myMemberships`, `getOrganization` e `myPermissions`. Avisos, membros e exportação continuam tentando de novo.
- **Login vencido (#52):** nas três telas a lista aparece logo, sem consultar o servidor. O dono é o da sessão guardada.

- **Limpeza por perda de acesso:** ficou em uma função só, `dropLostProjects`, no lugar de `dropProjectCopies`. A sessão não
  precisa de conferência à parte antes do pedido: o `guardedFetch` já recusa pedido com o token de outra pessoa ou sem dono.
- **Ordem das leituras:** vale o número da leitura, e não o relógio, para saber se a cópia é mais nova que a consulta.

## Problema
[FATO] RDO e EAP têm cópia no aparelho (ADR-0003), mas o caminho até eles não tem: a tela inicial, o painel da empresa, a lista
de obras e a página da obra (`ProjectView.vue`) dependem do servidor. Quem abre o app sem rede para antes de chegar à obra.

## Decisão proposta
[FATO] As cópias que já existem trazem o nome da obra: `rdo:<empresa>:<obra>` e `wbs-access:<empresa>:<obra>` (head `5f9cc76`
do #44).

[RECOMENDAÇÃO] Montar a lista a partir delas, **sem guardar nada novo**. Na tela inicial, quando o servidor não responde,
aparece "Obras guardadas neste aparelho", com links **diretos** para "RDO" e "EAP" de cada obra. A página da obra fica fora do
caminho, porque não tem cópia.

**Por que não guardar a lista de empresas e de obras com `cachedRead`:**
- ele grava toda resposta, e a tela inicial só descobre que a pessoa é cliente depois de ler. O cliente passaria a ter cópia;
- guardaria obras que não abrem sem rede;
- seria mais uma cópia para limpar. O RDO e a EAP continuam abrindo pelo `cachedRead`, sem mudança.

## O que fazer
1. **`src/features/offline/cache.ts`** (só estas duas funções novas):
   - `listSavedProjects(userId)`: lê primeiro as chaves e só depois os valores das três cópias da obra, para não carregar os
     RDOs de cada dia. Devolve empresa, obra, nome, se abre RDO, se abre EAP e a data de cada cópia. Segue as
     regras do `readCopy`: 30 dias, só da própria pessoa e nada se `cacheUntrusted()`.
   - `dropProjectCopies(userId, projectIds)`: apaga todas as cópias dessas obras. Não toca na fila (`outbox`). Ver "Limpeza na
     tela inicial".

   **Chaves**, todas com `<usuário>:` na frente. A chave do dia tem um trecho a mais que a da obra: separar pelo número de
   trechos e, com o mesmo número, pelo segundo trecho (`services`), nunca pelo começo do texto.

   | Chave | Conteúdo | Lista | Limpeza |
   |---|---|---|---|
   | `rdo:<empresa>:<obra>` | obra, acesso e datas | sim | sim |
   | `rdo:<empresa>:<obra>:<data>` | RDO do dia | não | sim |
   | `rdo:services:<empresa>:<obra>` | serviços para escolher no RDO | não | sim |
   | `rdo-confirmed:<empresa>:<obra>:<data>` | último RDO enviado deste aparelho | não | sim |
   | `wbs-access:<empresa>:<obra>` | nome e acesso | sim | sim |
   | `wbs-tree:<empresa>:<obra>` | árvore da EAP | só se existe | sim |
2. **`src/features/offline/SavedProjects.vue`**: a lista, com aviso e data. Carregada sob demanda, para o Dexie continuar fora da abertura
   (#32). A tela inicial só abre o banco, para listar ou limpar, se `offlineDbState()` for `'sim'`. Aparelho sem banco
   continua sem banco, e no navegador que não sabe dizer a lista não aparece: a garantia do cliente vem primeiro.
3. **`HomeView.vue`**: mostra a lista quando a leitura das empresas falha por rede ou passa de `CACHE_READ_TIMEOUT_MS` (2,5 s;
   mover a constante para `rawDb.ts`, que não carrega o Dexie). A leitura segue em segundo plano.
   **`src/features/organizations/api.ts`**: `myMemberships` passa a usar `.retry(false)`, regra do ADR-0003 para leitura com
   plano B.
4. **`OrgHomeView.vue`**: na falha por rede, mostra a mesma lista, só com as obras daquela empresa.

`ProjectsList.vue` não muda: sem rede, a lista nova aparece no lugar dela.

**Quando a obra entra na lista**

| Link | Cópias exigidas, todas dentro de 30 dias |
|---|---|
| RDO | `rdo:<empresa>:<obra>`, com obra encontrada e pessoa da equipe. O dia sem cópia abre em branco, com o aviso que já existe |
| EAP | `wbs-access` com obra encontrada **e** `wbs-tree` |

Se qualquer cópia da obra disser que ela não foi encontrada, a obra não aparece. Sem RDO nem EAP, também não. Se não sobrar
nenhuma, o texto explica: "Nenhuma obra guardada neste aparelho. Abra o RDO ou a EAP da obra ao menos uma vez com
internet."

**Textos:** "Sem resposta do servidor. Mostrando o que está guardado neste aparelho. Pode estar desatualizado." Não usar "Sem
conexão", que seria falso em rede lenta. Links "RDO" e "EAP (serviços da obra)", cada um com "salvo em dd/mm/aaaa hh:mm", e o
botão "Tentar de novo". Lista que aparece pela demora não rouba o foco nem
navega sozinha: se o servidor responder depois, ela é trocada pela tela normal, e o redirecionamento automático só acontece se
a pessoa ainda estiver na tela inicial.

## O que fica e o que não fica no aparelho
- **Novo:** nada. O nome da obra e os identificadores já estavam nas cópias do RDO e da EAP.
- **Não guardar:** nome e CNPJ da empresa, endereço, clientes, contatos, indicadores, alertas e documentos. Com mais de uma
  empresa, a lista não diz de qual é cada obra; ver a pergunta 1.
- **Cliente:** nada é gravado e o banco local não é criado.
- **Limpezas:** Sair, troca de conta, sessão encerrada e cópia vencida já apagam essas cópias. Este módulo acrescenta a perda
  de acesso.

## Recusa e falha de rede
- **Falha de rede** (`classifyFailure` = `network`) ou demora: mostra a lista.
- **Recusa ou sessão encerrada** (401, 403): não mostra a lista e segue a regra atual de erro e login.
- **Acesso perdido:** a RLS não recusa, só devolve menos linhas. A próxima seção trata disso.

## Limpeza na tela inicial
[FATO] `projects_select` só devolve a obra a quem é da equipe e, no caso do colaborador, está vinculado a ela. Empresa suspensa
não devolve obra nenhuma. Uma consulta só cobre, então, quem saiu da obra, saiu da empresa, virou cliente ou teve a empresa
suspensa.

**Escopo:** só cópias com o `user_id` da pessoa atual.

**Como:** depois que a lista de empresas responde, e antes do desvio para o portal, consultar `projects` (só `id`) pelos ids que
têm cópia e apagar as cópias das obras que não voltarem. Roda em segundo plano. Sem banco local ou sem cópias, não há consulta.

**Só apaga se:**
- a resposta veio completa e sem erro. Consultar em lotes de até 100 ids: resposta cortada pelo limite de linhas pareceria
  perda de acesso. Lote com erro não apaga nada;
- a sessão é válida e da mesma pessoa, antes do pedido e depois da resposta. Sem `uid` não há consulta: hoje a tela usa uma
  lista vazia nesse caso, que não é resposta do servidor;
- o app não está em modo só leitura (#52), a aba não está encerrada (`isTabCondemned`) e a época do cache não mudou;
- a cópia é mais antiga que o início da consulta. A gravada depois já passou pelo servidor.

**Resposta anônima:** a revisão levantou que um token vencido poderia gerar resposta vazia com 200. [FATO] Pelas migrações, o
papel `anon` não tem permissão em `organization_members` nem em `projects`, e o pedido anônimo deve falhar, não voltar vazio. A
regra da sessão fica assim mesmo, com teste, para a limpeza não depender desse detalhe.

**Leituras em curso:** não chamar `bumpCacheEpoch()`, que cancela as leituras de todas as obras. Marcar só as chaves apagadas,
para que uma leitura ou um envio do RDO iniciado antes não grave a cópia de novo. Leitura nova da mesma obra volta a gravar.
`rdo-confirmed` é gravada em `daily-reports/offline.ts`, fora do `cachedRead`, e precisa da mesma regra.

**Empresa com "Acesso suspenso":** [RECOMENDAÇÃO] a cópia sai, como em qualquer perda de acesso. O servidor já não deixa ler a
obra, e abrir o RDO ou a EAP com rede já troca a cópia de acesso por "não encontrada". Se a suspensão acabar, a cópia volta ao
abrir a obra com rede. Os envios pendentes ficam na fila.

**Limite que resta:** aparelho que não abre mais o app com rede mantém a cópia por até 30 dias.

**Login vencido (#52):** em modo só leitura a lista aparece logo, sem esperar o servidor, e só com as cópias do dono da sessão
guardada. Quem entrar por último, entre o #52 e este módulo, faz esse ajuste.

## Servidor que aceita e nunca responde
Aqui cabe só a tela inicial, com os 2,5 s que o `cachedRead` já usa. O limite para todas as telas vai em **PR próprio**: muda
toda leitura do app, inclusive o portal, e precisa de medição em rede lenta.

[RECOMENDAÇÃO] para esse PR:
- **Onde:** no `fetch` do cliente Supabase (`src/services/supabase.ts`), um ponto só.
- **O quê:** só leituras `GET` e `HEAD` do PostgREST. RPC de leitura é `POST` (portal, auditoria, fotos, progresso) e precisa
  de uma lista explícita de nomes.
- **Não usar `db.timeout`** do supabase-js: ele também corta as RPC de gravação. Cortada a espera, a gravação pode ter sido
  feita, e repetir pode duplicar. Cada gravação precisa ser conferida antes de ter limite.
- **O erro precisa ser `AbortError`:** [FATO] o postgrest-js 2.120 repete até 3 vezes um `TimeoutError` que não veio do sinal
  do pedido, e a espera seria multiplicada por quatro.
- **Valor:** 15 s por pedido, como no #75, a confirmar com medição. Leitura que já tem prazo próprio (`cachedRead`, 30 s em
  segundo plano) fica com o dela.
- **#75:** o limite dele continua até esse PR provar que cobre o mesmo caso.

## Critérios de aceite
**B1. Chegar à obra sem rede**
- **Dado** uma pessoa da equipe que abriu o RDO e a EAP da obra com internet
- **Quando** abre o app sem rede, pela tela inicial
- **Então** vê a obra com a data de cada cópia e chega ao RDO e à EAP em um toque

**B2. Só o que abre**
- **Dado** três obras: uma só com RDO, uma só com EAP e uma nunca aberta
- **Quando** a lista aparece sem rede
- **Então** a primeira tem só o link do RDO, a segunda só o da EAP e a terceira não aparece

**B3. Servidor que não responde**
- **Dado** obras guardadas e um servidor que aceita o pedido e não responde
- **Quando** passam 2,5 s
- **Então** a lista aparece; se a resposta chegar depois, entra a tela normal

**B4. Acesso perdido**
- **Dado** cópias das obras 1 e 2 e a pessoa retirada da obra 2, retirada da empresa dela, agora só cliente nessa empresa, ou com a
  empresa suspensa
- **Quando** abre a tela inicial com rede
- **Então** todas as cópias da obra 2 saem do aparelho, as da obra 1 ficam e a fila de envios não muda

**B4a. Na dúvida, não apaga**
- **Dado** obras guardadas
- **Quando** a consulta falha, não há `uid`, a sessão vence, a conta muda antes da resposta ou o app está em modo só leitura
- **Então** esta limpeza não apaga nada

**B4b. Leitura em curso**
- **Dado** a EAP da obra 1 e a da obra 2 ainda carregando
- **Quando** a limpeza apaga as cópias da obra 2
- **Então** a leitura da obra 1 termina e guarda a cópia, e a da obra 2 não traz a cópia de volta
- Limite aceito: vale na mesma aba. Outra aba com leitura já iniciada pode regravar a cópia, que sai na próxima abertura da tela
  inicial com internet.

**B5. Recusa**
- **Dado** obras guardadas
- **Quando** o servidor responde 401 ou 403
- **Então** a lista não aparece

**B6. Sair, trocar de conta e cópia vencida**
- **Dado** cópias da pessoa A, ou cópias com mais de 30 dias
- **Quando** A sai, B entra no mesmo aparelho, ou a cópia vence
- **Então** nenhuma dessas obras aparece

**B7. Cliente**
- **Dado** uma pessoa que é só cliente
- **Quando** abre o app, com e sem rede
- **Então** o banco `obra360-offline` não existe e nenhuma obra guardada é oferecida

**B8. Nada guardado**
- **Dado** uma pessoa da equipe sem cópias
- **Quando** abre o app sem rede
- **Então** vê o erro de conexão, a explicação e "Tentar de novo", sem convite para criar empresa

## Testes
- **Vitest, `cache.spec.ts`:** B2, B4 (os quatro casos), B4b e B6; as cinco chaves da tabela, com a do dia separada da chave
  da obra; modo só leitura usa as cópias do dono da sessão guardada; limpeza que falhou (`cacheUntrusted`) e obra não
  encontrada em uma das cópias.
- **Vitest, `HomeView.spec.ts` e `OrgHomeView.spec.ts`:** B3 com relógio simulado, B4a (erro, resposta
  vazia sem sessão, sem `uid`, outra conta, modo só leitura e lote incompleto), B5 e B8; resposta tardia não navega se a
  pessoa já saiu da tela.
- **E2E, contra o build com service worker:** B1 (fechar a aba, cortar a rede e abrir `/`) e B7. Acrescentar a tela nova aos
  testes de acessibilidade.
- **`bundle:check`** **:** o Dexie continua fora do pacote inicial e do portal.
- Sem migração e sem mudança de RLS, logo sem pgTAP novo.

## Visão mínima na página da obra (aprovada em 18/12/2026)

[RECOMENDAÇÃO] A lista na tela inicial não resolve "Voltar à obra": a partir do RDO ou da EAP, a pessoa cai em `ProjectView.vue`,
que não tem cópia. Quando a leitura falhar por rede (nunca por recusa), mostrar ali o nome da obra e os links de RDO e EAP
vindos de `listSavedProjects`, filtrados por empresa e obra, sem formulário, indicadores ou outro dado novo.

**Critério B9.** **Dado** a obra aberta antes com internet, **quando** a pessoa toca em "Voltar à obra" sem rede, **então** vê o
nome da obra e chega ao RDO e à EAP em um toque.

### Testes a escrever (lista, sem código)
- [ ] `cache.spec`: obra com só RDO, só EAP e nenhuma cópia; chave do dia separada da chave da obra; cópia de 30 dias vencida;
      cópia de outra pessoa; limpeza que falhou; obra "não encontrada" em uma das cópias.
- [ ] `cache.spec`: perda de acesso apaga só as cópias da obra, não toca na fila e não é desfeita por leitura em curso.
- [ ] `HomeView.spec` e `OrgHomeView.spec`: rede caída e servidor que demora 2,5 s mostram a lista; resposta tardia não navega se
      a pessoa já saiu; 401 e 403 não mostram a lista; aparelho sem cópias mostra o erro e "Tentar de novo".
- [ ] `HomeView.spec`: limpeza não apaga com consulta com erro, sem `uid`, sessão vencida, outra conta, modo só leitura ou lote
      incompleto.
- [ ] `ProjectView.spec`: falha de rede mostra a visão mínima; 403 mostra o erro; cliente não cria o banco local; obra de outra
      empresa ou pessoa não aparece; nenhum formulário na visão mínima.
- [ ] E2E contra o build com service worker: B1, B7 e B9 (RDO e EAP até "Voltar à obra" e de volta, sem rede).
- [ ] Acessibilidade das duas telas novas e `bundle:check` sem subir limite (Dexie fora do pacote inicial e do portal).

### O que mudou na main em 18/12/2026 (#38 e #101) e entra na lista
[FATO] A tela inicial já mostra erro com "Tentar novamente" quando a leitura das empresas falha; a fila e o Dexie só carregam
depois que se sabe que a pessoa é da equipe (`src/features/offline/lazy.ts`); há orçamento de pacote (`bundle-budget.json`);
a fila passou a limitar o tempo de cada **envio**, o que não muda o limite de leituras proposto acima.

- [ ] `HomeView.spec`: a lista guardada aparece junto do erro, sem tirar o "Tentar novamente", que ainda recarrega as empresas.
- [ ] `HomeView.spec`: ler a lista sem rede não depende de `startOfflineQueue` (que só roda com as empresas carregadas) nem
      cria o banco local em aparelho que não o tem (B7); com cópias marcadas como não confiáveis (`cacheUntrusted`), nada aparece.
- [ ] E2E: depois de voltar a rede pela lista, a fila liga e envia o que estava pendente, uma vez só.
- [ ] `bundle:check`: a lista entra sob demanda; a tela do RDO está quase no limite de 166 KB.

## ADR
Não precisa de ADR novo: o ADR-0003 já prevê o cache das obras atribuídas. Acrescentar a ele uma nota de implementação com a
lista montada a partir das cópias, a limpeza por obra e o limite que resta: aparelho que não abre mais o app com rede mantém a
cópia por até 30 dias. O limite único de espera registra a própria nota no PR dele.

## Fora do escopo
Cópia da página da obra, de documentos, fotos e FVS; baixar obras antes de abri-las; busca e filtros sem rede; portal.
Botão "Apagar dados deste aparelho": ideia para depois do piloto. Sair já apaga as cópias, e apagar também os envios pendentes
poderia perder registro de obra.

## Perguntas
**Respondidas em 18/12/2026;** ver "Decisões", no começo.
1. Quem trabalha em mais de uma empresa precisa ver o nome dela na lista? [RECOMENDAÇÃO] Não no piloto: exigiria guardar um dado
   novo. Se precisar, guardar só o nome, e só de quem é da equipe.
2. Empresa suspensa: a cópia sai do aparelho, como recomendado acima, ou só deixa de aparecer na lista?

**Para o advogado**, só perguntas, sem afirmar que haja exigência:
- O prazo de 30 dias da cópia no aparelho é adequado?
- Que cuidados tomar quando o celular é pessoal, e não da empresa?
- Como tratar dado pessoal escrito no texto livre do RDO e guardado no aparelho?
- A cópia local sem criptografia, já registrada como risco aceito no ADR-0003, é aceitável?

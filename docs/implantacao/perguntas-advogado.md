# Perguntas ao advogado: piloto do Obra360

> Folha para entregar pronta ao advogado. **Nada aqui está respondido.** As respostas valem só quando o responsável pelo produto as registrar.
> O texto é de apoio e foi escrito para quem **não conhece o aplicativo**. Os textos entre aspas, em citação, foram copiados do aplicativo como estão hoje.
> As perguntas A1 a A19 já registradas estão em [../planejamento/perguntas-pendentes.md](../planejamento/perguntas-pendentes.md). Esta folha aponta para elas (“veja A…”) em vez de repetir a numeração.

## 1. O que é o Obra360, em um parágrafo

O Obra360 é um aplicativo para construtoras acompanharem obras pelo celular ou pelo computador, inclusive sem sinal (o que é digitado fica guardado no aparelho e é enviado depois). Registra a lista de serviços da obra e o avanço de cada um, fotos de serviço, o diário de obra (RDO) com clima, efetivo por função e equipamentos, fichas de verificação de serviço (FVS) e não conformidades, documentos e relatórios em PDF, e deixa o cliente da obra ver, num portal de leitura, só o que a construtora publicar. Guarda: e-mail e nome de quem usa; o registro profissional (conselho e número) de quem valida serviços; nome, tipo de pessoa, e-mail e telefone do cliente, com CPF ou CNPJ opcional e só mascarado; endereço da obra (o texto livre é só da equipe; bairro, cidade e UF o cliente vê); textos livres digitados nas anotações; fotos (a versão que circula não leva a localização; o original com localização só é guardado em serviço oculto e só administrador e engenheiro o abrem); e um registro de aceite e de ciência com usuário, data e hora do servidor, **IP, navegador (user-agent)**, código de integridade (hash) e versão do conteúdo. Os dados ficam no banco e no armazenamento de arquivos da Supabase; o site e a geração de PDF passam pela Cloudflare (o conteúdo do RDO e dos relatórios é enviado ao serviço de renderização para virar PDF); o e-mail do link de acesso sairá por um serviço de e-mail ainda a escolher. Quem vê: a empresa usuária, por papel (administrador e engenheiro veem toda a obra; colaborador, só as obras a que foi atribuído; cliente, só o publicado e só das obras a que foi vinculado); a trilha de auditoria e as informações de IP e navegador não aparecem para o cliente. O **painel da plataforma** (a equipe do Obra360) vê só nome da empresa, data de cadastro, situação (com o motivo, quando a própria equipe suspende), contagem de pessoas por papel, convites em aberto, o dia do último acesso e a última atividade; não vê nomes, e-mails, telefones nem registros profissionais de pessoas, nem o conteúdo de obras, fotos, documentos e aceites (`docs/adr/0009-painel-da-plataforma.md`; funções `platform_*` em `supabase/migrations/20261203000100_painel_plataforma.sql`). **À parte**, existe o acesso técnico direto ao banco de quem administra o projeto, para operar a plataforma e atender pedidos formais; ele não passa por esse painel. Pelo que está nos termos em rascunho, a empresa usuária é a controladora e a plataforma é a operadora, e isso é uma das coisas a confirmar.

## 2. O que trava o começo do piloto (perguntas 1 a 4)

### Pergunta 1. Termos de uso, política de privacidade e DPA; termo de piloto
- **Contexto mínimo:** hoje os três documentos que a pessoa aceita ao entrar são **rascunhos de poucas linhas**, marcados como “não vigente como texto final”. O aceite grava a versão, o hash do texto, a data e hora do servidor, o IP e o navegador. O piloto vai usar dados reais de uma construtora.
- **Perguntas:**
  1. Os três textos precisam ser escritos e revisados. Quem é controlador, operador e suboperador no desenho acima?
  2. O piloto precisa de um **termo próprio** (uso em teste, o app pode falhar, o que for crítico continua também no papel)? Se sim, o que ele precisa dizer e quem o assina?
  3. A política precisa explicar, entre outras coisas, para que servem o IP e o navegador gravados (veja A2 a A4 e A12).
- **Resposta do advogado:** ______________________________

### Pergunta 2. Pedido do titular de dados
- **Contexto mínimo:** na tela “Meu perfil”, no aceite e no rodapé do portal aparece um contato para pedidos sobre dados pessoais. Quem atende ainda não foi decidido (sem a decisão, o aplicativo mostra um texto neutro). Hoje não existe canal próprio no aplicativo; para pedidos sobre IP e navegador, a extração seria manual, por quem administra o banco.
- **Perguntas:** a exportação feita pelo administrador da construtora basta para atender um pedido de acesso, ou o Obra360 precisa de canal próprio? Quem atende e em que forma? (veja A7 e A8)
- **Resposta do advogado:** ______________________________

### Pergunta 3. Dado pessoal lançado por engano
- **Contexto mínimo:** a equipe é orientada a **não** escrever CPF, saúde ou nome de trabalhador nas anotações e a **não** fotografar pessoas, documentos, telas ou placas com dados. Mas o campo é livre e pode acontecer. O aplicativo **não apaga** foto nem registro fechado (RDO fechado, FVS concluída, ciência), por desenho: evidência técnica, trilha imutável.
- **Perguntas:** quem pode pedir a remoção, quem executa e em quanto tempo? Como isso convive com a regra de guarda das evidências adotada pelo projeto (veja `docs/adr/0004-armazenamento-e-retencao.md`)? Até lá, o procedimento é não publicar ao cliente e avisar o administrador: ele basta? (veja A4, A16 e A18)
- **Resposta do advogado:** ______________________________

### Pergunta 4. Texto de “assinatura eletrônica simples” e avisos legais dos PDFs
- **Contexto mínimo:** o fechamento do RDO, a conclusão da FVS e a ciência do cliente são apresentados como **assinatura eletrônica simples**, com usuário, data e hora do servidor, hash, IP e navegador. O aplicativo diz que isso não é assinatura qualificada, não é laudo e não substitui ART, RRT ou TRT. A responsabilidade técnica fica com o responsável técnico (as perguntas ao RT estão na seção 4). Os textos abaixo estão **em várias telas e nos PDFs**: mudar ou retirar a frase implica mudar todos.
- **Perguntas:** o desenho e os textos abaixo estão corretos e suficientes? Devem ser mantidos, trocados por uma redação de “documento em fase de teste” ou retirados durante o piloto? (veja A5, A6 e A12)
- **Textos atuais (copiados do aplicativo):**
  - Fechamento do RDO (`src/features/daily-reports/DailyReportView.vue`):
    > O fechamento registra uma assinatura eletrônica simples (Lei 14.063/2020), com autoria, data e hora do servidor e hash SHA-256. A validação técnica do conteúdo cabe ao responsável técnico. O registro tem finalidade documental e a responsabilidade técnica continua vinculada à ART, RRT ou TRT aplicável.
  - Ciência do cliente, no portal (`src/features/client-portal/components/PortalAcknowledgment.vue`):
    > Ciência indica que você viu este conteúdo. Não é aprovação técnica nem aceite da obra. O sistema registra, em assinatura eletrônica simples (Lei 14.063/2020), quem tomou ciência, quando, o IP e o navegador usados e qual versão do conteúdo foi vista. A ciência não é laudo, não é assinatura qualificada e não substitui ART, RRT ou TRT. A avaliação técnica e o aceite da obra continuam com o responsável técnico e com o contrato entre as partes.
  - Trilha de ciência, tela da equipe (`src/features/projects/ProjectAcknowledgments.vue`):
    > A ciência registra a leitura do conteúdo como assinatura eletrônica simples com trilha (Lei 14.063/2020). A assinatura qualificada é uma modalidade distinta. A ciência confirma somente a leitura, sem aceite definitivo da obra ou renúncia a direitos. A aprovação técnica cabe ao profissional habilitado.
  - Aprovação da FVS (`src/features/quality/QualityView.vue`):
    > A aprovação registrada aqui é uma assinatura eletrônica simples (Lei 14.063/2020): não é assinatura qualificada e não substitui ART, RRT, TRT nem laudo. A decisão técnica continua com o profissional habilitado.
  - Aviso impresso no PDF do RDO, versão em uso (`supabase/functions/rdo-pdf/template-v2.ts`):
    > Cópia gerada pelo sistema a partir dos registros fechados. Cada página traz a obra, o código da exportação e a data e a hora de geração registradas pelo servidor (horário de Brasília). O fechamento do RDO e cada adendo são registrados no sistema como assinatura eletrônica simples (Lei nº 14.063/2020), gravando o usuário que registrou e a data e a hora do servidor. Cada RDO e adendo traz o código de integridade (SHA-256) do conteúdo salvo no sistema, que permite conferir, em confronto com o registro original no sistema, se esse conteúdo foi alterado; esse código não se refere ao arquivo deste PDF. Este arquivo PDF é apenas uma cópia gerada pelo sistema: não possui assinatura eletrônica avançada nem qualificada (ICP-Brasil), não tem carimbo do tempo oficial emitido por entidade credenciada (padrão RFC 3161), não é laudo técnico e não substitui ART, RRT ou TRT. O fechamento no sistema não equivale à validação técnica; o conteúdo técnico e sua validação continuam sob responsabilidade do responsável técnico.
  - Rodapé do PDF de relatório ao cliente (`supabase/functions/report-pdf/template-v1.ts`):
    > Este relatório registra os dados informados para o período e não é laudo técnico, boletim de medição nem aceite de obra. Não substitui ART, RRT ou TRT. A conferência técnica e a responsabilidade pelo conteúdo cabem ao responsável técnico indicado acima.
- **Resposta do advogado:** ______________________________

## 3. Antes de usar dados reais com fornecedores, e depois do piloto

### Pergunta 5. Fornecedores que tocam dados pessoais (suboperadores)
- **Contexto mínimo:** a Cloudflare recebe o conteúdo do RDO e dos relatórios para gerar o PDF e hospeda o site; a Supabase guarda os dados; um provedor de e-mail enviará o link de acesso (e, se for ligado, avisos de nova atualização; hoje desligado). O que é enviado ao provedor de e-mail do link de acesso é o endereço de e-mail da pessoa. A região do banco é escolhida na criação do projeto (a preferência registrada é o Brasil, a confirmar).
- **Perguntas:** cada um entra como suboperador? Basta o DPA de cada fornecedor com cláusulas-padrão, ou é preciso fornecedor no Brasil? Por quanto tempo guardar o registro de envio de e-mail? O rodapé do e-mail deve identificar a construtora como controladora? (veja A1, A9, A10 e `docs/adr/0015-email-transacional.md`)
- **Resposta do advogado:** ______________________________

### Pergunta 6. O que acontece com os dados depois do piloto
- **Contexto mínimo:** no fim, o administrador pode pedir a exportação dos dados (arquivo ZIP, disponível por 24 horas, com links de poucos minutos; o arquivo contém dados pessoais e os originais de serviço oculto com localização, e não tem senha) e baixar os PDFs dos RDOs. O app orienta guardar em local restrito e apagar a cópia.
- **Perguntas:** o Obra360 guarda ou apaga os dados da construtora depois do piloto, e em quanto tempo? Quem baixa o arquivo responde pela guarda? A empresa suspensa pode exportar? (veja A13 e A17)
- **Resposta do advogado:** ______________________________

## 4. Para o responsável técnico (não é para o advogado)

Pergunte ao responsável técnico da obra piloto, antes de levar os textos da pergunta 4 ao advogado:
1. A frase “O fechamento do RDO no sistema é assinatura eletrônica simples” e o restante do aviso do PDF do RDO estão corretos do ponto de vista técnico (veja R8 em [../planejamento/perguntas-pendentes.md](../planejamento/perguntas-pendentes.md))?
2. O rodapé do relatório ao cliente (“não é laudo técnico, boletim de medição nem aceite de obra…”) descreve bem o que o documento é?
3. Quais itens de FVS valem como ponto de partida na obra real? Os modelos de exemplo são DEMONSTRATIVOS e o aplicativo diz que a validação é dele.
4. Quem valida os serviços (“Pode validar serviços”) tem registro profissional informado?

## 5. O que anexar

| Anexo | Onde está no repositório | Observação |
|---|---|---|
| Termos, política e DPA em uso | `supabase/migrations/20261201000300_m01_rpcs.sql` (seção “documentos legais iniciais (RASCUNHOS)”) | São os rascunhos de poucas linhas. O texto final é publicado depois pelo painel da plataforma (`/dev`) e não fica no repositório; anexar o texto que a construtora aceitará. |
| Aceite e sua tela | `src/features/organizations/LegalAcceptance.vue` | Mostra cada documento e o aceite; grava versão, hash, data e hora, IP e navegador. |
| Aviso do PDF do RDO (versão em uso e a anterior) | `supabase/functions/rdo-pdf/template-v2.ts`, `template-v1.ts` | Texto copiado na pergunta 4. |
| Rodapé do PDF de relatório | `supabase/functions/report-pdf/template-v1.ts` | Idem. |
| Geração de PDF e retenção de arquivos | `docs/adr/0006-geracao-de-pdf.md`, `docs/adr/0004-armazenamento-e-retencao.md` | |
| E-mail transacional (proposto) | `docs/adr/0015-email-transacional.md` | Status “Proposto”. |
| CPF e CNPJ mascarados | `docs/adr/0010-cpf-cnpj-mascarados.md` | |
| Perguntas já registradas | `docs/planejamento/perguntas-pendentes.md` (A1 a A19, R8) | |
| Seção de LGPD e suboperadores do roteiro | `docs/implantacao/roteiro.md` (“LGPD (validar com o advogado)”) | |
| Guias de uso por papel | `docs/guia/` (administrador, engenheiro, colaborador, cliente) | Mostram o que a equipe e o cliente leem. |
| Roteiro do piloto | `docs/guia/roteiro-piloto.md` | Decisões do piloto, com o que está em aberto. |

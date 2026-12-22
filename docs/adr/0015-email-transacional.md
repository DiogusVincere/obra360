# ADR-0015 — Envio de e-mail transacional

**Status:** Proposto · **Data:** 10/12/2026

## Contexto

Duas histórias precisam de e-mail transacional fora do login:

- US-18: avisar os clientes vinculados de que há "nova atualização" publicada, sem dados pessoais no corpo além do
  nome da obra.
- C-04: avisar o admin de que a exportação de dados está pronta. Hoje ele precisa voltar à tela.

O ADR-0001 reserva o e-mail para Edge Functions. O ADR-0008 orçou o e-mail transacional e recomendou Resend no MVP e
Amazon SES em escala, com valores consultados em 01/12/2026. Faltava decidir o provedor, o papel dele na LGPD e as
regras de conteúdo. Os e-mails de autenticação (convite, link de acesso, troca de senha) saem pelo Supabase Auth e
também precisam de SMTP próprio em produção, porque o SMTP padrão do Supabase serve só para testes e tem limite baixo
[HIPÓTESE: conferir na data na documentação do Supabase Auth].

## Opções

| Opção | Custo (conferir na data) | DPA e transferência internacional | Região | Entregabilidade (SPF/DKIM/DMARC) | Esforço para dev solo |
|---|---|---|---|---|---|
| **Supabase Auth SMTP** (SMTP padrão) | Incluído no plano | Coberto pelo DPA do Supabase (já suboperador) | A do projeto | Remetente do Supabase; sem domínio próprio | Nenhum, mas serve só para e-mails de autenticação e com limite baixo [HIPÓTESE] |
| **Resend** | Free: 3.000/mês, máx. 100/dia; Pro US$ 20/mês para 50.000 (ADR-0008, fonte resend.com/pricing, 01/12/2026) | DPA e cláusulas para transferência: conferir na data | EUA por padrão; outras regiões: conferir na data | Domínio próprio com DKIM e SPF guiados; DMARC no DNS | Baixo: API HTTP simples, SDK, também atende como SMTP do Supabase Auth |
| **Amazon SES** | US$ 0,10 por 1.000 (ADR-0008, fonte aws.amazon.com/ses/pricing, 01/12/2026) | DPA da AWS; região `sa-east-1` disponível [HIPÓTESE: conferir na data] | Pode ficar no Brasil se `sa-east-1` oferecer SES | Domínio próprio, DKIM fácil; saída do sandbox e tratamento de bounce e reclamação por conta própria | Médio a alto: conta AWS, IAM, sandbox, SNS para bounces |
| **Postmark** | Conferir na data (não orçado no ADR-0008) | DPA: conferir na data | EUA/UE: conferir na data | Foco em transacional; boa reputação [HIPÓTESE] | Baixo: API simples, SMTP para o Supabase Auth |
| **Brevo** | Free com limite diário e rodapé da marca [HIPÓTESE no ADR-0008]; conferir na data | DPA; empresa na UE [HIPÓTESE: conferir na data] | UE [HIPÓTESE] | Domínio próprio com DKIM | Baixo, mas a plataforma mistura marketing e transacional |

Volume do MVP: 36 a 1.080 e-mails por mês nos cenários do ADR-0008, dentro da camada gratuita do Resend. O limite de
100 por dia pode travar um dia com muitas publicações [HIPÓTESE].

## Decisão proposta

1. **Provedor:** Resend no MVP, com domínio próprio (subdomínio de envio, por exemplo `avisos.<domínio>`), SPF, DKIM e
   DMARC (`p=none` no início, `quarantine` depois de 30 dias sem falhas). Usar o mesmo Resend como SMTP do Supabase
   Auth, para todos os e-mails saírem do mesmo domínio.
2. **Saída para escala:** Amazon SES quando passar da camada gratuita ou se a região no Brasil pesar na decisão
   jurídica. A troca fica isolada atrás de uma interface `EmailProvider` na Edge Function (como `StorageProvider`).
3. **Fila no banco:** a publicação (US-18) e a exportação pronta (C-04) gravam um pedido de envio numa tabela com RLS
   (só a plataforma lê). Uma Edge Function envia de forma idempotente (chave por evento e destinatário) e registra o
   estado, sem o corpo. O limite diário vira atraso, não perda.
4. **Regras de conteúdo:**
   - Assunto e corpo só com o nome do produto (`APP_NAME`), o nome da obra e um link para o app ou portal, que exige
     login. Nada de texto da atualização, fotos, valores, nomes de pessoas, CPF/CNPJ ou endereço da obra.
   - O link não carrega token de acesso nem dado pessoal na URL.
   - E-mail do C-04: "a exportação está pronta" e o link para a tela. Os links de download continuam gerados só na
     tela, por 10 minutos.
   - Logs do provedor e da fila guardam id do evento, destinatário e estado. O conteúdo fica no provedor só pelo prazo
     mínimo configurável (conferir na data).
5. **Opt-out:**
   - Cliente: link "parar de receber avisos desta obra" no rodapé, que leva a uma tela com login (sem token de
     descadastro na URL) e grava a preferência por obra. O portal continua mostrando as atualizações.
   - Admin: o aviso de exportação é transacional e vinculado ao pedido feito por ele; preferência na tela do perfil.
   - E-mails de autenticação não têm opt-out.
   - Bounce permanente ou reclamação desliga o envio para o endereço até ele ser corrigido.

## Consequências

- (+) Custo zero no MVP, API simples, domínio próprio desde o início (entregabilidade e marca).
- (+) A fila desacopla a publicação do envio: falha do provedor não bloqueia o engenheiro.
- (−) Mais um suboperador fora do Brasil (Resend), com transferência internacional a tratar no contrato.
- (−) Limite diário do Free; mais uma tabela, uma função e um agendamento (envio e reenvio) no roteiro de implantação.
- (−) Configuração de DNS (SPF, DKIM, DMARC) depende de quem controla o domínio.
- (−) Atualização publicada há mais de 48 h que o agendador não chegou a enfileirar (agendador parado) não é enviada depois: é de propósito, para ligar ou religar o envio sem despejar histórico. O aviso continua no portal.
- (−) A Resend responde 409 quando a mesma chave volta com outro texto, e o envio conta esse caso como enviado. A chave leva destinatário, remetente, nome e endereço do produto, então só o nome da obra muda o texto. A documentação da Resend não diz se um pedido recusado também guarda a chave: se guardar, e a obra for renomeada antes da nova tentativa, o item conta como enviado sem ter saído.
- (−) No modo SMTP (só teste local) não há chave de idempotência: uma mensagem pode sair duas vezes se a função cair entre o servidor aceitar e o banco marcar "enviado".

## Custo

US$ 0 por mês no MVP (camada gratuita do Resend, ADR-0008, conferir na data). Acima dela, US$ 20 por mês no Resend Pro
ou cerca de US$ 0,10 por 1.000 e-mails no SES (mesma fonte, conferir na data). Esforço estimado: M (fila, função,
preferências, testes pgTAP de RLS e Vitest do conteúdo).

## Perguntas

**Ao Renan (produto):**
1. Qual domínio será usado para envio e quem administra o DNS?
2. Os clientes recebem um e-mail por atualização ou um resumo diário? (O resumo reduz o volume e o risco do limite.)
3. O aviso de exportação pronta vai só para quem pediu ou para todos os admins?
4. Remetente: nome do produto ou nome da construtora (a empresa é o controlador)?

**Ao advogado:**
1. Base legal do aviso ao cliente: execução de contrato da construtora com o cliente, ou consentimento? Muda a forma do
   opt-out.
2. O provedor de e-mail entra como suboperador no contrato com os tenants? Basta o DPA do provedor com cláusulas-padrão
   para a transferência internacional (Resolução CD/ANPD nº 19/2024), ou é preciso provedor no Brasil?
3. Por quanto tempo guardar o registro de envio (destinatário, data, estado)?
4. O rodapé precisa identificar a construtora como controladora e o Obra360 como operador?

## Implementação preparada (US-18, desligada)

[FATO] O código da US-18 está pronto e **desligado por padrão**, sem tornar este ADR aceito: migração `20261227000100_us18_email_nova_atualizacao`
(fila `app.email_outbox`, chave `app.email_settings.updates_enabled = false`), Edge Function `email-dispatch` e passos em
`docs/implantacao/roteiro.md` (seção 4b). Implementa o que o ADR recomenda (fila no banco, envio por função de servidor, corpo só com
produto, obra e link). Não implementa: resumo diário, opt-out por obra, bounce/reclamação, aviso do C-04.
[HIPÓTESE R13] Sem resposta do produto: um e-mail por atualização publicada, só para clientes vinculados à obra, remetente pelo nome do produto.
[HIPÓTESE] Sem purga na fila: `app.email_outbox` guarda só id do perfil, da obra e estado; prazo de retenção depende da pergunta 3 ao advogado. Atualização despublicada e republicada não reenvia (o pedido cancelado permanece).
[RECOMENDAÇÃO] Decidir se o texto leva o nome da construtora e o motivo do aviso, para o cliente não tomar por golpe (hoje, só produto, obra e link).
Para aceitar o ADR, o usuário decide as perguntas ao Renan e ao advogado acima e o provedor; o PR da US-18 lista as decisões.

## Pendências

- Conferir na data: preços e limites de Resend, SES, Postmark e Brevo; DPA e regiões de cada um; o limite do SMTP padrão
  do Supabase Auth.
- Depois da aprovação: migração da fila e das preferências, Edge Function de envio, agendamento no roteiro de
  implantação e atualização da US-18 e do C-04.

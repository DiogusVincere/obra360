# ADR-0014 — Retenção de IP e user-agent

**Status:** Proposto · **Data:** 10/12/2026

> **Situação em 24/12/2026:**
> - A leitura por coluna de `terms_acceptances` (seção 4) entrou na migração `20270106000100_termos_ip_por_coluna.sql`, que também tira IP e user-agent da cópia em `audit_logs`. O resto segue proposto e espera o advogado.
> - `app.report_link_failures` não entrou no sistema: `resolve_report_link` limita acessos por link (30 por minuto) e não guarda endereço nem hash dele. Onde este texto cita essa tabela, leia como proposta.

## Contexto

O sistema grava o IP e o user-agent (navegador e aparelho) em quatro lugares. Hoje nenhum deles tem finalidade, prazo ou leitor definidos por escrito.

| Onde | Colunas | Quando grava | Migração | Quem lê hoje |
|---|---|---|---|---|
| `public.terms_acceptances` | `ip inet`, `user_agent text` | Aceite dos termos de uso e da política (RPC de aceite do M01) | `20261201000200_m01_identidade.sql`, `20261201000300_m01_rpcs.sql` | O próprio titular e o admin da organização. O `grant select` é da tabela inteira, então o IP e o user-agent ficam visíveis. |
| `app.daily_report_closure_proofs` | `ip inet`, `user_agent text` | Fechamento do RDO (prova da assinatura eletrônica simples) | `20261210000100_c02_rdo.sql` | Ninguém pela aplicação: schema `app`, FORCE RLS e privilégios revogados de todos os papéis. |
| `public.customer_acknowledgments` | `ip inet`, `user_agent text` | Ciência do cliente em relatório ou atualização (`portal_acknowledge`) | `20261223000100_c03_relatorios_ciencia.sql` | Ninguém lê essas duas colunas: o grant de leitura é por coluna e as deixa de fora. Admin e engenheiro leem o restante da trilha. |
| `app.report_link_failures` | `client_hash text` (SHA-256 de `'c03-link:' \|\| endereço`), `created_at` | Tentativa falha de abrir link público de relatório (`resolve_report_link`) | `20261223000100_c03_relatorios_ciencia.sql` | Ninguém pela aplicação. As linhas são apagadas depois de 1 hora. |

Fora do banco da aplicação também ficam IPs:
- nos logs de autenticação do Supabase (`auth.audit_log_entries`, coluna `ip_address`);
- nos logs de API e de Edge Functions do provedor, com prazo definido pelo plano contratado (conferir na data).

O IP vem de `app.request_ip()` (`20261201000100_m01_helpers.sql`). A ordem é `cf-connecting-ip`, depois `x-real-ip`, depois o último item de `X-Forwarded-For`. O primeiro item de `X-Forwarded-For` é controlado pelo visitante e não é usado. A Edge Function `report-pdf` segue a mesma regra. **[HIPÓTESE]** Na topologia de produção, esses cabeçalhos são reescritos pela borda. Falta confirmar.

Restrições do projeto que se aplicam (AGENTS.md §6 e §7, ADR-0004, ADR-0005):
- Registros críticos (RDO fechado, ciência, relatório) são imutáveis por trigger. Não há `UPDATE` silencioso.
- Evidências técnicas têm retenção mínima de 5 anos após a entrega da obra.
- Logs não guardam dado pessoal desnecessário.
- O tenant (construtora) é o controlador e o Obra360 é o operador. **[HIPÓTESE]** Falta confirmar com advogado.

IP e user-agent são dados pessoais (identificam ou tornam identificável a pessoa). A revisão LGPD do C-03 marcou como Importante a falta de finalidade, prazo, leitor e aviso.

## Decisão proposta

### 1. Finalidade

Há só duas finalidades, e nenhum outro uso é permitido. Em particular, ficam proibidos analytics, perfil de uso e treinamento de IA.

- **Prova de autoria e de momento de um ato eletrônico:** aceite de termos, fechamento de RDO e ciência do cliente. Junto com usuário, carimbo do servidor e hash do conteúdo, IP e user-agent compõem a trilha da assinatura eletrônica simples (Lei 14.063/2020).
- **Segurança contra abuso:** limitar tentativas de link inválido. Aqui o sistema guarda só um hash do endereço, nunca o IP em claro.

### 2. Base legal

**[HIPÓTESE, validar com advogado]**

- **Prova de ato:**
  - LGPD art. 7º, VI: exercício regular de direitos em processo judicial, administrativo ou arbitral.
  - Art. 7º, V: execução de contrato, para o aceite de termos e o RDO contratado.
  - Como reforço, art. 7º, IX: legítimo interesse do controlador em comprovar a ciência.
- **Limite de tentativas:** art. 7º, IX (legítimo interesse) e art. 46 (dever de segurança), com dado minimizado por hash e prazo de 1 hora.

### 3. Prazo

| Registro | Prazo proposto | Depois do prazo |
|---|---|---|
| `customer_acknowledgments.ip/user_agent` | Igual ao da evidência da obra: 5 anos após a entrega (`projects.handover_on`), ou após o arquivamento se não houver entrega registrada | Anonimizar IP e user-agent (gravar `null`) por rotina de manutenção auditada. O resto da trilha (quem, quando, hash) fica. |
| `app.daily_report_closure_proofs.ip/user_agent` | Igual ao do RDO: 5 anos após a entrega | Mesma anonimização |
| `terms_acceptances.ip/user_agent` | Enquanto a conta existir, mais 5 anos após o encerramento | Mesma anonimização |
| `app.report_link_failures` | 1 hora (já implementado) | Apagar a linha |

**Proposta para conciliar com a imutabilidade (ADR-0005):** a anonimização é a única mudança permitida nessas linhas.
- Uma função de manutenção, executada só por `service_role` em rotina agendada, troca `ip` e `user_agent` por `null`. A trava de imutabilidade passa a aceitar exatamente essa mudança e nenhuma outra.
- Cada execução grava em `audit_logs` a quantidade de linhas e o período, sem os valores.
- O hash de conteúdo e o encadeamento (`integrity_ledger`) não incluem IP nem user-agent, então a prova de integridade continua válida.
- **[HIPÓTESE]** A anonimização no prazo atende à eliminação do art. 16. Falta validar.

O IP **não** é truncado na gravação. O IP completo é o que dá valor de prova ao registro, e o risco é controlado pelo acesso restrito e pelo prazo. Truncar fica como alternativa (seção Alternativas, item C).

### 4. Quem lê

- Nenhum papel da aplicação lê IP ou user-agent por SQL. Isso já vale para `customer_acknowledgments` e `daily_report_closure_proofs`.
- **Mudança proposta:** em `terms_acceptances`, revogar a leitura das colunas `ip` e `user_agent` de `authenticated`. O `grant select` passa a ser por coluna, como no C-03. O titular continua vendo o próprio aceite sem esses metadados. O direito de acesso do art. 18 é atendido pela exportação abaixo.

### 5. Exportação auditada

Uma RPC única, por exemplo `export_evidence_metadata(p_kind, p_id, p_reason)`:
- só o admin do tenant chama;
- motivo obrigatório: pedido do titular, processo judicial ou administrativo, auditoria;
- devolve, para um registro, o IP, o user-agent, o carimbo e o hash;
- grava em `audit_logs` quem exportou, quando, qual registro e o motivo, sem copiar o IP nem o user-agent para o log;
- tem limite de chamadas por hora, no padrão P0429.

Esta RPC fica para um módulo próprio, depois do C-03. Até lá, a extração só por pedido formal, feita pelo operador com `service_role` e registrada manualmente.

### 6. Aviso ao titular

- Na ciência do portal: o texto já foi incluído (C-03, `PortalAcknowledgment.vue`, constante `ACK_NOTICE`).
- No fechamento do RDO: texto equivalente na tela de fechamento (pendência).
- No aceite de termos: o próprio termo e a política de privacidade devem citar o registro de IP e user-agent, a finalidade e o prazo (pendência de redação jurídica).

## Alternativas

- **A. Não gravar IP nem user-agent.** Reduz risco e trabalho de LGPD, mas enfraquece a prova da assinatura eletrônica simples, que passa a ter só usuário, horário e hash. Rejeitada: a prova é o motivo do registro.
- **B. Guardar só o hash do IP.** Evita o dado em claro, mas o hash do IPv4 é revertido por força bruta em minutos, então continua sendo dado pessoal e quase não ajuda a prova. Mantida só para o limite de tentativas (`report_link_failures`).
- **C. Truncar o IP** (/24 no IPv4, /48 no IPv6). Reduz a identificação, mas perde valor de prova, porque a operadora não identifica o assinante por um endereço truncado. Fica para decisão do advogado.
- **D. Prazo único curto, por exemplo 6 meses** (o prazo de registros de acesso do Marco Civil, art. 15). É mais simples, mas fica menor que o prazo de prescrição e de garantia da obra. A ciência perderia a prova antes do fim de uma possível disputa.
- **E. Cofre separado** (outro banco ou bucket cifrado). Isola melhor, mas custa mais e complica a operação para um desenvolvedor só. Pode ser revisto com escala.

## Consequências

- Os prazos e a finalidade ficam documentados e o tenant tem o que citar na política de privacidade.
- É preciso uma migração para:
  - a função de anonimização e a rotina agendada;
  - o ajuste das travas de imutabilidade das três tabelas;
  - o `grant` por coluna em `terms_acceptances`;
  - a RPC de exportação;
  - testes pgTAP de cada item.
- A anonimização abre uma exceção controlada à imutabilidade. Ela fica escrita na trava, testada e registrada em `audit_logs`.
- O suporte deixa de ver o IP do aceite de termos pela aplicação. Fica só a exportação auditada.

## Custo

- Desenvolvimento estimado em 1 a 2 dias: migração, RPC, rotina, testes e texto de aviso no RDO.
- Infraestrutura sem custo novo: a rotina roda no `pg_cron` do Supabase, conforme o plano (conferir na data).
- Consulta jurídica sobre as perguntas abaixo.

## Perguntas ao advogado

1. O Obra360 é operador e a construtora é a controladora desses dados de IP e user-agent? Ou o Obra360 é controlador do aceite dos seus próprios termos de uso (`terms_acceptances`)?
2. Qual base legal usar para gravar IP e user-agent como prova de aceite, de fechamento de RDO e de ciência: art. 7º, V, VI ou IX? É preciso registrar teste de legítimo interesse (LIA)?
3. O prazo de 5 anos após a entrega da obra é adequado para a prova de ciência e de RDO? Considere a garantia do art. 618 do Código Civil e os prazos de prescrição. Deve ser maior?
4. Para `terms_acceptances`, qual prazo depois do encerramento da conta?
5. Anonimizar (trocar IP e user-agent por nulo) num registro marcado como imutável, mantendo a trilha e o hash, atende à eliminação do art. 16? Ou o titular pode pedir a eliminação antes do prazo, e em que hipótese recusamos?
6. Truncar o IP na gravação é preferível a guardar completo, sabendo que reduz o valor de prova?
7. O texto de aviso da ciência (`ACK_NOTICE`) basta como informação ao titular? Ou precisa de consentimento ou de link para a política?
8. Guardar por 1 hora o hash do endereço de quem erra o link (`report_link_failures`) exige aviso na política de privacidade?
9. A trilha atual (usuário autenticado, carimbo do servidor, hash SHA-256 do conteúdo, IP, user-agent e encadeamento no ledger) basta para caracterizar assinatura eletrônica simples (Lei 14.063/2020) e ter valor de prova numa disputa sobre a obra?
10. O pedido de acesso do titular (art. 18) pode ser atendido pela exportação feita pelo admin da construtora? Ou o Obra360 precisa de um canal próprio?

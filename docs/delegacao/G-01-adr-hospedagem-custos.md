# Brief G-01 — ADR-0007 (hospedagem do frontend) e ADR-0008 (custo mensal)

**Responsável:** Gemini · **Branch:** `docs/g-01-adr-hospedagem-custos` · **Depende de:** nada. Pode começar agora.

## Objetivo
Dois ADRs com dados de preço **atuais, com fonte e data de consulta**, para decidir hospedagem e documentar o custo mensal (critério de sucesso do MVP).

## Leia antes
`AGENTS.md` (§3: preços sempre "conferir na data"); prompt mestre §19.5, §32, §35, §40; ADR-0001 e ADR-0004 (formato e premissas de volume).

## Entregas
**`docs/adr/0007-hospedagem-frontend.md`** — comparar ao menos Cloudflare Pages, Vercel, Netlify e Supabase/hosting estático próprio para uma SPA/PWA Vue:
preço, limites do plano gratuito e pago, uso comercial permitido no plano gratuito, CDN no Brasil, headers de segurança/CSP, cache do Service Worker, deploy por GitHub Actions, domínio próprio + HTTPS. Decisão recomendada com motivos.

**`docs/adr/0008-custos-mensais.md`** + **`docs/planejamento/custos-3-10-30-obras.md`** — tabela de custo mensal em R$ e US$ (com câmbio e data usados) para 3, 10 e 30 obras simultâneas, por item:
Supabase (plano, banco, storage, egress, projeto de homologação), hospedagem do frontend, e-mail transacional (comparar 2–3 provedores), dump externo semanal (R2 ou S3), domínio `.com.br` (Registro.br), monitoramento de erros (camada gratuita vs. paga).
Premissas de volume: ADR-0004 (~150 fotos/obra/mês, ~0,5 MB, variantes display + thumb, originais só de serviço oculto ~20%), portal com 2 clientes/obra acessando 2×/semana.
Incluir cenário pessimista (2× fotos, 3× acessos) e o ponto em que migrar fotos antigas para R2 passa a compensar.

## Regras
- Toda cifra com **link da fonte oficial e data de consulta**. Sem fonte = marcar [HIPÓTESE].
- Não alterar ADRs aceitos (0001–0005). Se os dados contradisserem um deles, escrever seção "Impacto em ADR-0001/0004" com a recomendação — a decisão é do dono do projeto.
- Formato de ADR igual aos existentes: Contexto, Decisão, Alternativas (tabela), Consequências, Custo. Status: **Proposto**.

## Pronto quando
Os três arquivos existem, todas as cifras têm fonte e data, a planilha soma corretamente, e há uma recomendação clara com custo mensal estimado para 3 obras (cenário do MVP).

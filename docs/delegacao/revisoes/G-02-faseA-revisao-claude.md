# Revisão do brief G-02, fase A (design do portal do cliente)

**Revisor:** Claude · **Data:** 01/12/2026 · **Veredito:** APROVAR COM AJUSTES (nada bloqueante).

Pontos fortes: os 5 itens da fase A foram entregues. Os textos separam bem execução, validação técnica, ciência e aceite, e o RDO aparece como "Diário de obra".
O protótipo não usa recursos externos, não tem scripts suspeitos e não contém dados pessoais reais. Também não implementa a ciência, que é do C-03. Dos 20 contrastes declarados, 19 conferem.

## Importante (ajustar antes da fase B)
1. **`.vscode/extensions.json`** recomenda `openai.codex-audio`, que não tem relação com o projeto. Remover o arquivo ou recomendar só extensões do projeto (Vue Official, ESLint).
2. **Atributo `hidden` anulado no CSS** (`prototypes/portal/styles.css:234,290`). `.icon-back-btn` e `.header-actions` usam `display:flex`, que sobrepõe `hidden`: o botão "Obras" e o "Sair" aparecem onde não deviam. Adicionar `[hidden]{display:none!important}`.
3. **Modais sem foco preso** (`app.js:1510-1565, 1758`; `index.html:129,173`). Usam `aria-modal`, mas o Tab escapa para a página. Implementar o foco preso ou `inert` no fundo, como o próprio guia promete (WCAG 2.4.3).
4. **`<script type="module">`** (`index.html:208`) não abre via `file://`, ao contrário do que diz o README. Usar script `defer` ou documentar `npx serve prototypes/portal`.
5. **Garantia × acesso de 5 anos** (`app.js:~705, 1000-1004`; `01-fluxo-telas.md:69,169`; `03-glossario:28`). O acesso ao histórico por no mínimo 5 anos (§22.7) **não** é o prazo de garantia. Separar os dois:
   - "Obra entregue em dd/mm/aaaa — histórico disponível para consulta"
   - "Prazo de garantia informado pela empresa: dd/mm/aaaa", exibido somente quando `warranty_until` existir.
6. **Links compartilhados (§22.8) faltam no fluxo.** Incluir a tela de link compartilhado nos estados válido, expirado e revogado, com mensagem neutra.

## Textos ao cliente (engenharia)
- "Sem impacto na previsão de entrega" (`app.js:~385`) é uma promessa de prazo. Trocar por "avaliaremos eventual impacto no prazo".
- "ART de Reforma (Plano NBR 16280 — …)" (`app.js:~725`) mistura dois documentos e cita norma. Separar ART e plano de reforma e retirar a citação.
- Serviço oculto marcado no nível errado: o que fica oculto é a **armação** (pilares, vigas). Renomear para "Armação dos pilares" ou revisar `isHiddenWork`.
- Linguagem interna: trocar "publicação oficial do engenheiro" por "Publicado pelo engenheiro" e "Validação técnica (separada da execução)" por "Serviços conferidos pelo engenheiro".
- **Dados demonstrativos parecidos demais com reais:** "Eng. Renan Silva · CREA-SP 5060000000" reaproveita o nome do cliente real do projeto, e o nº de ART tem formato realista. Trocar por "Eng. Responsável (DEMONSTRATIVO) · CREA-XX 000000" e ART "000000 (DEMONSTRATIVO)".
- Padronizar um único termo entre "Em ajuste", "Em ajuste técnico" e "Pendência em correção".

## Sugestões
- `02-guia-visual.md:89`: `#111827` sobre `#7ED6DF` tem contraste de **10,62:1**, não 11,90:1 (passa do mesmo jeito).
- Botão primário com cor de marca clara (`#F2C94C` sobre branco, 1,59:1): adicionar borda (WCAG 1.4.11).
- A indicação "(WCAG AA ✓)" do seletor de tema é fixa: calcular de verdade e usar `aria-live="off"` ou debounce.
- Fontes de 12–12,5 px e botões de 32–40 px contradizem o mínimo do próprio guia (14 px / 44 px).
- Na fase B, usar sempre `{{ }}` no Vue, nunca `v-html`.

## Observação de processo
A fase A ficou no mesmo commit inicial (`aae78cd`) porque o repositório git ainda não existia quando o Gemini trabalhou. A partir de agora, seguir `docs/delegacao/README.md` §2: branch `design/g-02-portal`, com um PR contendo só `docs/design/portal` e `prototypes/portal`.

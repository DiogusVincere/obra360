# Brief C-03 — Relatórios PDF, ciência do cliente e links compartilháveis

**Responsável:** Codex · **Branch:** `feat/c-03-relatorios-ciencia` · **Fatia:** 0.1b
**Depende de:** ADR-0006 (geração de PDF) **aceito**; módulos 3 (progresso/snapshots) e 5 (portal) mergeados.

## Objetivo
Relatório de andamento (semanal/mensal) e fotográfico em PDF, imutável, compartilhável por link com validade, e ciência auditável do cliente.

## Leia antes
`AGENTS.md`; prompt mestre §22.8, §23, §27; modelo de domínio "Comunicação e histórico"; backlog E11 (US-29 a US-31); ADR-0005 e **ADR-0006**.

## Escopo
**Banco:** `report_snapshots`, `shared_links`, `customer_acknowledgments`.
- Geração conforme ADR-0006. Snapshot guarda `data jsonb`, `pdf_sha256`, identificador único impresso no rodapé de cada página; imutável.
- Conteúdo do PDF: logotipo e cores da empresa, obra/cliente/RT com nº da ART/RRT, período, progresso físico e validado (separados), etapas concluídas, em execução, pendências, fotos `visible_to_client` (variante `display`, sem GPS), data de geração.
- `shared_links`: token aleatório ≥ 128 bits, armazenado só como hash; validade; revogação; contador de acesso; rate limit. URL sem nome, CPF ou e-mail.
- Ciência: RPC grava usuário, `now()` do servidor, IP, user-agent, hash e versão do conteúdo exibido. Imutável. Só cliente com `project_clients.can_acknowledge`.

**Frontend:** `src/features/reports` (gerar, listar, compartilhar, revogar) e componente de ciência no portal (`src/features/client-portal` — **somente** o componente de ciência; demais telas do portal são do G-02).
Texto obrigatório: "Ciência indica que você viu este conteúdo. Não é aprovação técnica nem aceite da obra."
Botão "Enviar por WhatsApp" = link `https://wa.me/?text=` com a URL do relatório (sem API do WhatsApp).

## Fora do escopo
Boletim de medição, dossiê de entrega, assinatura ICP-Brasil/gov.br.

## Pronto quando
- pgTAP: matriz RLS; snapshot e ciência imutáveis; cliente sem `can_acknowledge` não registra ciência; cliente de outra obra não vê relatório.
- Testes de link: expirado, revogado, token inválido → negado; acesso válido incrementa contador.
- PDF gerado duas vezes do mesmo snapshot tem o mesmo conteúdo de dados; `pdf_sha256` confere com o arquivo armazenado.
- Lint, type-check, testes verdes; saída no PR.

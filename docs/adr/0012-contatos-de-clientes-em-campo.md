# ADR-0012 — Contatos de clientes em campo

**Status:** Proposto · **Data:** 02/12/2026

## Contexto

Colaboradores atribuídos à obra precisam falar com clientes em campo. A política anterior permitia consultar a linha inteira de `clients`, incluindo observações internas, endereço e máscara de CPF ou CNPJ.

## Decisão

[FATO] Administradores e engenheiros conservam o acesso à tabela de cadastro. Colaboradores ativos recebem somente identificador, nome, e-mail e telefone na projeção `list_c01_client_contacts`, limitada aos clientes vinculados às suas obras. O banco bloqueia a leitura da tabela base pelo colaborador.

## Alternativas e consequências

Apenas ocultar observações na tela deixaria os dados disponíveis pela API. A projeção limita a resposta do banco e exige que as telas de campo usem o contrato de contatos. Alterações nas observações continuam no cadastro interno.

## Custo

Sem serviço adicional. O painel usa a projeção para a busca e a paginação de contatos.

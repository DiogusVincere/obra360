# ADR-0010 — CPF e CNPJ do cliente somente mascarados

**Status:** Aceito (02/12/2026)

## Contexto

[FATO] O US-04 exige identificação opcional e exibição mascarada. O brief do C-01 também previa acesso ao número completo para administradores e engenheiros. Os fluxos de clientes e obras desta entrega usam apenas a máscara para identificação visual.

## Decisão

[FATO] O C-01 recebe CPF ou CNPJ na gravação e persiste somente a máscara. Frontend, banco e auditoria usam o valor mascarado após a gravação. O número completo não fica disponível para consulta posterior em nenhum papel.

## Alternativas e consequências

- Persistir o valor completo com acesso restrito permitiria consulta e exportação, com controles adicionais de acesso e registro. A entrega atual não tem uma história que dependa desse valor.
- Persistir a máscara reduz a exposição e impede recuperar o valor original ou distinguir documentos diferentes com a mesma máscara. A identificação de um cliente usa o UUID do cadastro.

## Custo

[FATO] Sem infraestrutura adicional. Uma história futura que exija o número completo deverá definir a finalidade e a captura, pois os números anteriores não podem ser recuperados.

# ADR-0009 — Painel da plataforma (desenvolvedor)

**Status:** Aceito (01/12/2026, escolhas do responsável pelo produto) · **Data:** 01/12/2026

## Contexto

O responsável pelo produto precisa acompanhar quem usa a plataforma, a adoção e a saúde das contas, e agir em casos
de suporte (suspender empresa, avisos, publicar termos). A plataforma é **operadora** de dados (AGENTS.md §7): o
conteúdo das empresas (obras, fotos, clientes finais, documentos, dados pessoais de usuários) pertence ao
controlador (a empresa cliente) e não pode ser lido para finalidade própria.

## Decisão

1. **Rota `/dev` no mesmo app**, com o mesmo login por link mágico. O acesso depende de o usuário estar em
   `app.platform_admins` (schema não exposto pela API). Ninguém se promove pela aplicação: a inclusão é feita por SQL
   com acesso de dono do banco.
2. **O que o painel vê** [FATO, escolha registrada]: empresa e métricas — nome, data de cadastro, situação, contagem de
   pessoas por papel, convites em aberto, último acesso de algum membro e última atividade registrada.
   **Não vê**: nomes, e-mails, telefones ou registros profissionais de pessoas; conteúdo de obras, fotos, documentos e
   aceites. O administrador da plataforma **não ganha** acesso pelas políticas RLS das tabelas de negócio; tudo passa
   por funções `platform_*` que devolvem apenas agregados.
3. **Ações**: suspender/reativar empresa (bloqueia todo o acesso dos membros via `app.is_member`/`has_role`/
   `can_manage_users`), publicar avisos para todos os usuários e publicar nova versão de termos, privacidade e DPA.
   Toda ação gera registro em `audit_logs` com o autor; a suspensão fica visível na auditoria da própria empresa.

## Alternativas

- **App separado**: mais isolado, porém dobra deploy, hospedagem e manutenção para um desenvolvedor solo.
- **Ver usuários (nome/e-mail) por empresa**: útil para suporte, mas é tratamento de dado pessoal para finalidade do
  operador; exigiria base legal, previsão no DPA e log de cada consulta. Fica fora até haver essa base.
- **Só agregados da plataforma**: mais seguro, mas impede suporte e cobrança por empresa.

## Consequências

- Nova tabela `public.platform_announcements` (sem `organization_id`, é da plataforma), colunas `suspended_at` e
  `suspended_reason` em `organizations`, tabela `app.platform_admins` e funções `public.platform_*`.
- Uso de armazenamento por empresa entra quando houver bucket (módulos de fotos/documentos).
- **[RECOMENDAÇÃO] obrigatória antes de produção**: exigir MFA (AAL2) para administradores da plataforma.
- Custo: zero de infraestrutura; consultas agregadas rodam sob demanda.

## Reversão

Migração `20261203000100_painel_plataforma.sql` documenta o `drop` de cada objeto e restaura os helpers de acesso.

## Revisão de RLS (01/12/2026)

- Corrigido: `accept_invitation` recusa convite de empresa suspensa; `get_invitation` não revela o nome dela.
- Corrigido: `app.platform_admins` com RLS habilitada sem políticas; helpers de acesso com checagem de suspensão inline.
- Corrigido: último acesso por empresa só com granularidade de dia (evita expor o instante de login de uma pessoa).
- Mantido: documentos marcados como rascunho continuam valendo como versão vigente, porque hoje só existem
  rascunhos e o frontend usa a mesma regra. Publicar exige confirmação na tela. Revisar quando houver versão final.
- Feito (18/12/2026, migração `20261228000100`): `app.is_platform_admin()` exige AAL2; o app cadastra e pede o TOTP no
  `/dev`. `platform_is_admin()` só diz à própria pessoa que ela é administradora, sem liberar dados. Recuperação no
  roteiro de implantação, seção 6b.

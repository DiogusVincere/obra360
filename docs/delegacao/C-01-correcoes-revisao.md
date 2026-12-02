# C-01 — Correções da revisão cruzada

**Para:** Codex · **Data:** 02/12/2026 · **Branch:** `feat/c-01-clientes-obras` (base revisada: `b820ee2`)

## Situação

Revisão cruzada (RLS, LGPD/segurança, engenharia civil) concluída. **Nenhum bloqueio de isolamento entre empresas.**
Verificações em `b820ee2`: pgTAP 441/441, lint 0, typecheck 0, Vitest 35, build ok.

O merge na `main` fica condicionado às correções **obrigatórias** abaixo. As **opcionais** podem entrar agora ou virar
pendência registrada no PR.

## Regras

- A migração `20261204000100_c01_clientes_obras.sql` **ainda não foi mergeada**: corrija nela mesma (não crie migração
  de correção). Não edite migrações da `main`.
- Testes novos no `07_c01_clientes_obras.sql` (ajuste `plan(n)`); o que for regra geral vai no `01_sentinela_rls.sql`.
- Não altere `src/shared/ui/*`, `src/features/platform/*`, `src/features/auth/*`. Use o visual existente.
- Commits pequenos em pt-BR no imperativo. **Proibido** qualquer coautoria/assinatura de IA (AGENTS.md §8).
- Decisão nova de comportamento → registre no ADR correspondente (ou ADR novo).

## Obrigatórias

### 1. Cliente só vê a versão publicada, sem campos internos (RLS + LGPD)

Hoje a visibilidade é por `documents.visible_to_client`: ao publicar, o cliente passa a ler **todas** as versões
(inclusive rascunhos), `document_versions.notes`, UUIDs de autor e hashes, e os anexos de todas as versões.

- Adicione `published_at timestamptz` (ou equivalente) em `document_versions`; a política de cliente em
  `document_versions` e `attachments` exige versão publicada.
- Cliente lê por **projeção** sem `notes`, `created_by`/autor e hashes internos: view `security_invoker` (ou RPC
  definer com `search_path = ''`) e revogue do cliente o acesso à linha inteira da tabela base.
- Despublicar o documento (`visible_to_client = false`) corta o acesso imediatamente.
- Registre o comportamento em ADR (pode ser seção no ADR do C-01).
- pgTAP: v1 interna + v2 publicada → cliente vê só v2; cliente não lê `notes`; despublicar corta; cliente de outra obra
  não lê versão nem anexo de documento publicado.

### 2. Auditoria sem dado pessoal completo (LGPD)

`audit_logs` (append-only) grava nome, e-mail, telefone, endereço e `notes` de `clients`, `technical_responsibilities`
e `document_versions`. Isso é dado pessoal que nunca mais sai.

- Implemente exclusão de colunas por tabela no trigger de auditoria (ex.: lista de colunas sensíveis por tabela, gravadas
  como `"[omitido]"` ou só o nome da coluna alterada) **sem alterar a função da `main`**: se precisar mudar
  `app.audit`, crie uma função de auditoria própria do módulo ou registre "mudança solicitada" no PR.
- Mínimo: `clients` (nome, e-mail, telefone, endereço, notes), `document_versions.notes`, campos pessoais de
  `technical_responsibilities`.
- pgTAP: alterar e-mail/telefone do cliente não deixa o valor em `audit_logs`; a linha de auditoria existe.

### 3. `attachments` imutável

O anexo guarda `sha256_*`, `size_bytes` e `storage_key` e hoje aceita `UPDATE`/`DELETE`.

- Trigger `before update or delete` e `before truncate`, como em `document_versions`.
- Única transição permitida: `upload_status` de `pending` → `complete` (sem mudar nenhuma outra coluna).
- pgTAP: update de hash, tamanho ou chave falha (também como `postgres`/`service_role`); delete falha;
  `pending → complete` passa; `complete → pending` falha.

### 4. Lacunas de pgTAP

- `has_function_privilege` negando `anon` e `authenticated` em `reserve_project_pdf`, `record_project_pdf`,
  `expired_project_pdf_uploads` e `clear_expired_project_pdf_upload`.
- `reserve_project_pdf`/`record_project_pdf` com `p_actor` colaborador, cliente e admin de outra empresa → `42501`.
- Colaborador vinculado: matriz de INSERT/UPDATE/DELETE em `clients`, `projects`, `documents`, `document_versions`,
  `technical_responsibilities` (o esperado é o que a política define; deixe explícito).
- Papel `engineer`: leitura e escrita na própria empresa; nada na outra.
- Colaborador com `project_members.archived_at` preenchido e colaborador de empresa suspensa: não leem.
- Cliente com `project_clients.archived_at` preenchido: não lê. Anexo `pending`: cliente não lê.

### 5. Textos de engenharia (tela de ART/RRT/TRT, alertas, alvará)

- Conselhos: CREA, CAU, CFT **e CRT**; rótulo do campo "Conselho profissional". CFT identificado como federal.
- Aviso fixo na tela: "O sistema não confere o número nem a autenticidade junto ao conselho. Essa conferência continua
  com o responsável técnico."
- PDF da ART/RRT/TRT **opcional**; sem PDF, exiba a etiqueta "sem comprovante anexado".
- Data de baixa com rótulo conforme a situação escolhida (ex.: "Encerrada em", "Baixada em").
- Alerta sem ART de execução: "Nenhuma ART/RRT/TRT de execução registrada. Confirme com o responsável técnico se é
  exigida nesta obra."
- Alvará vencido: "Validade informada já passou. Confirme a renovação."
- Lista de atividades técnicas: inclua "Direção técnica" e marque a lista como editável/"validar com o RT" (sem inventar
  requisito normativo, AGENTS.md §4).
- Opcional no mesmo commit: rótulo "CNO", "Administração (custo + taxa)", marcar campos opcionais.

## Opcionais (podem virar pendência no PR)

- `force row level security` em `projects` e `technical_responsibilities`; sentinela exige `relforcerowsecurity`.
- Teste de que não há política em `storage.objects` para o bucket `org-files` (`pg_policies`).
- Sentinela: toda view de `public` com `security_invoker = true`.
- Bucket: `on conflict do update` também restaura `allowed_mime_types` e `file_size_limit`.
- `record_project_pdf`: comparar `metadata->>'size'` do objeto com `p_size`.
- Edge Function `project-pdf`: falhar fechado sem `PROJECT_PDF_ALLOWED_ORIGIN` (sem `*`); só consumir a reserva depois
  de validar o arquivo; não depender de `requireInternal` vindo do cliente para substituir PDF publicado.
- Validar chaves e tipos booleanos de `client_visibility`.
- Decidir (e registrar) se empresa/obra arquivada bloqueia escrita via REST.
- `project_members`: aceitar só membro ativo com papel colaborador.
- Confirmar se o colaborador deve ler contato do cliente (`email`, `phone`, `address`, `notes`) e documentos `contract`/
  `legal`; se não, projeção.

## Verificações (definição de pronto)

```sh
npx supabase db reset
npm run db:test
npm run db:types     # commitar database.ts se mudar
npm run lint
npm run typecheck
npm test
npm run build
```

## Entrega

- Commits na mesma branch, a partir de `b820ee2`.
- No PR/execução: saída das verificações, o que foi feito de cada item obrigatório, quais opcionais ficaram como
  pendência e qualquer "mudança solicitada" (ex.: `app.audit`).
- Depois disso: nova rodada de revisão e merge na `main` com aprovação do usuário.

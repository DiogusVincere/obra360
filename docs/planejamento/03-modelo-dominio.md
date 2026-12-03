# Etapa 3 — Modelo de domínio do MVP

**Estado:** Aprovado (01/12/2026) · **Data:** 01/12/2026 · Somente entidades do MVP (etapa 2). Depende de ADR-0002, 0003, 0004, 0005.

Convenções (todas as tabelas de negócio): `id uuid` (v7), `organization_id`, `created_at`, `updated_at`, `created_by`,
`archived_at` quando aplicável. `→` = FK. `1─N` = cardinalidade. Enum entre `{}`.

## 1. Diagrama (texto)

```
organizations 1─N organization_members N─1 profiles(auth.users)
organizations 1─N invitations
organizations 1─N terms_acceptances N─1 profiles

organizations 1─N clients 1─N project_clients N─1 projects
                     clients 0..1─1 profiles            (cliente com acesso ao portal)
organizations 1─N projects 1─N project_members N─1 profiles
                  projects 1─N technical_responsibilities (self-ref: parent_id → principal)

wbs_templates 1─N wbs_template_nodes (árvore, parent_id)
projects 1─N wbs_nodes (árvore, parent_id; folha = serviço)
wbs_nodes(serviço) 1─N progress_entries
wbs_nodes 1─N weight_changes
wbs_nodes 1─N status_history
projects 1─N progress_snapshots

inspection_templates 1─N inspection_template_versions 1─N inspection_template_items
wbs_nodes(serviço) 1─N inspections N─1 inspection_template_versions
inspections 1─N inspection_answers N─1 inspection_template_items
inspections 0..1─N nonconformities N─1 wbs_nodes

attachments 1─N attachment_links ─→ {project, wbs_node, inspection, nonconformity,
                                     daily_report, project_update, document_version}
projects 1─N documents 1─N document_versions ─→ attachments

projects 1─N daily_reports 1─N daily_report_entries
             daily_reports 1─N daily_report_addenda

projects 1─N project_updates (linha do tempo publicada)
profiles 1─N customer_acknowledgments ─→ {project_update, report_snapshot}
projects 1─N report_snapshots 1─N shared_links
organizations 1─N data_exports
* 1─N audit_logs (append-only, genérico por tabela/linha)
```

## 2. Entidades

### Identidade e acesso
| Entidade | Campos principais | Observações |
|---|---|---|
| `organizations` | name, legal_name, cnpj?, logo_path, brand_color, settings jsonb | `settings`: exigir foto em oculto, revalidar após alteração etc. |
| `profiles` | id = auth.users.id, full_name, phone, professional_council {CREA,CAU,CFT,CRT}?, council_number?, council_uf? | Registro profissional para validação técnica. |
| `organization_members` | organization_id, profile_id, role {admin, engineer, collaborator, client}, can_validate, can_publish, can_manage_users, status | Papel fixo + flags (etapa 2 §3.3). Único (org, profile). |
| `invitations` | email, role, client_id?, project_ids[], token_hash, expires_at, used_at, revoked_at | Uso único; token só como hash. |
| `terms_acceptances` | profile_id, document {terms, privacy, dpa}, version, content_hash, accepted_at, ip, user_agent | Imutável. |

### Clientes e obras
| Entidade | Campos principais | Observações |
|---|---|---|
| `clients` | name, person_type {PF,PJ}, document_number? (cifrado/mascarado), email, phone, address jsonb?, notes, status, profile_id? | Cadastro separado da conta. |
| `projects` | code, name, description, cover_attachment_id?, type {residential_new, renovation, extension, commercial, condominium, other}, contract_mode {administration, lump_sum, unit_price, labor_only, consulting}, financed bool, financing_agent?, address jsonb, property_registration?, built_area numeric?, permit_number?, permit_expires_on?, approved_project bool, approved_on?, cno?, planned_start/end, actual_start/end, handover_on?, warranty_until?, status {planning, awaiting_start, in_progress, suspended, completed, in_warranty, archived, cancelled}, client_visibility jsonb | `client_visibility` tem default derivado de `contract_mode`. |
| `project_clients` | project_id, client_id, can_acknowledge | N clientes por obra. |
| `project_members` | project_id, profile_id, can_update_services, can_publish | Colaborador só vê obras atribuídas. |
| `technical_responsibilities` | project_id, type {ART,RRT,TRT}, number, professional_name, profile_id?, council, uf, activities[] {design_*, execution, supervision, report, consulting}, registered_on, closed_on?, status {active, closed, replaced, cancelled}, parent_id?, document_version_id? | Indicador "sem ART de execução" = derivado. |

### Planejamento e progresso
| Entidade | Campos principais | Observações |
|---|---|---|
| `wbs_templates` | name, description, project_type, is_demo, archived_at | Template residencial = DEMONSTRATIVO, um por empresa, criado com a empresa. Sem versão no MVP: corrigir = salvar de novo e arquivar o antigo (**[FATO] módulo 3 parte B, 03/12/2026**). |
| `wbs_template_nodes` | template_id, parent_id?, kind {group, service}, name, description, position, default_weight, unit, requires_inspection, is_hidden_work | Copiado para a obra; imutável. `inspection_template_id` entra com o módulo de FVS. |
| `wbs_nodes` | project_id, parent_id?, kind {group, service}, path ltree, position, name, description, weight numeric ≥0, active | **Somente `kind=service`**: measurement_method {percent, quantity, milestones}, unit?, planned_qty?, executed_qty?, percent numeric 0–100, op_status {not_started, in_progress, finished, suspended, cancelled, not_applicable}, quality_status {not_applicable, awaiting_inspection, approved, rejected, in_correction, awaiting_reinspection}, requires_inspection, inspection_template_id?, is_hidden_work, visible_to_client, responsible_id?, planned/actual dates, priority | CHECK garante campos de serviço só em folhas. "Concluído" = derivado (ADR-0002). |
| `progress_entries` | wbs_node_id, percent_before, percent_after, executed_qty?, justification?, source {field, admin, sync}, client_created_at | Append-only. Redução exige justificativa (CHECK). |
| `weight_changes` | wbs_node_id, weight_before, weight_after, reason | Append-only. |
| `status_history` | entity, entity_id, field {op_status, quality_status, project_status, nc_status}, from, to, reason? | Append-only, preenchido por trigger. |
| `progress_snapshots` | project_id, taken_at, kind {weekly, manual, report}, physical_percent, validated_percent, tree jsonb, published bool | Base para curva S futura. |

### Qualidade
| Entidade | Campos principais | Observações |
|---|---|---|
| `inspection_templates` | name, service_category?, is_demo, active | "Modelo sugerido — validar com o RT" quando is_demo. |
| `inspection_template_versions` | template_id, version int, published_at | Versão publicada = imutável. |
| `inspection_template_items` | version_id, position, text, requires_photo, required | Texto do engenheiro, nunca norma transcrita. |
| `inspections` (FVS) | wbs_node_id, template_version_id, inspector_id, attempt int, status {draft, submitted, approved, rejected}, result_at (servidor), notes, content_hash, previous_inspection_id? | Reinspeção = novo registro (`attempt+1`). Imutável após approved/rejected. |
| `inspection_answers` | inspection_id, item_id, answer {conforming, non_conforming, not_applicable}, justification? | N/A exige justificativa. |
| `nonconformities` | project_id, wbs_node_id?, inspection_id?, origin {fvs, inspection_visit, client, other}, title, description, severity {low, medium, high, critical}, responsible_id?, due_on?, probable_cause?, corrective_action?, status {open, analysis, correcting, awaiting_reinspection, resolved, closed}, closed_at?, visible_to_client | Visibilidade obrigatória quando afeta segurança/prazo (regra de UI + alerta). |

### Arquivos e documentos
| Entidade | Campos principais | Observações |
|---|---|---|
| `attachments` | project_id, kind {photo, document}, storage_key, thumb_key?, original_key?, mime, size_bytes, width?, height?, sha256_original, sha256_stored, captured_at?, uploaded_at (servidor), author_id, description, location_text?, is_hidden_work, visible_to_client, upload_status {pending, complete, failed} | Ver ADR-0004. GPS guardado só em coluna restrita. |
| `attachment_links` | attachment_id, target_type, target_id | Polimórfico; integridade validada por trigger. |
| `documents` | project_id, category {design, technical_responsibility, legal, contract, memorial, report_test, safety, manual, other}, title, visible_to_client | |
| `document_versions` | document_id, version int, attachment_id, notes | Nunca apaga versão anterior. |

### Campo (RDO)
| Entidade | Campos principais | Observações |
|---|---|---|
| `daily_reports` | project_id, report_date, weather_morning, weather_afternoon {sun, cloud, rain, storm}, workable_morning/afternoon bool, next_day_plan, status {draft, closed}, closed_by, closed_at (servidor), content_hash, technical_responsibility_id? | Único (project, report_date). Imutável quando closed. |
| `daily_report_entries` | daily_report_id, type {workforce, equipment, service, material_received, visit, instruction, occurrence, pending}, wbs_node_id?, role_name?, quantity numeric?, own_or_third {own, third}?, text | Append-only enquanto rascunho permite edição. |
| `daily_report_addenda` | daily_report_id, text, author_id, created_at (servidor), content_hash | Correção pós-fechamento. |

### Comunicação e histórico
| Entidade | Campos principais | Observações |
|---|---|---|
| `project_updates` | project_id, type {milestone, progress, photos, validation, issue, document, schedule, report, delivery}, title, body, published_at?, author_id, wbs_node_id? | Linha do tempo do cliente; só publicados visíveis. |
| `customer_acknowledgments` | profile_id, client_id, target_type {project_update, report_snapshot}, target_id, content_hash, content_version, acknowledged_at (servidor), ip, user_agent | Imutável. Ciência ≠ aprovação. |
| `report_snapshots` | project_id, kind {progress_weekly, progress_monthly, photo}, period_start, period_end, data jsonb, pdf_attachment_id, pdf_sha256, generated_at | Imutável. |
| `shared_links` | report_snapshot_id \| project_id, token_hash, expires_at, revoked_at, access_count | Sem dados pessoais na URL. |
| `data_exports` | requested_by, status, file_key?, expires_at | Só admin. |
| `audit_logs` | table_name, row_id, action {insert, update, delete}, old jsonb, new jsonb, actor_id, at (servidor), request_id | Append-only (ADR-0005). |

## 3. Regras de domínio centrais
1. Só folhas (`kind=service`) recebem execução; pais são agregados (ADR-0002).
2. Progresso físico do nó = Σ(peso_i × prog_i) / Σ(peso_i) sobre filhos ativos, excluindo `cancelled`/`not_applicable`.
   Pesos são **relativos entre irmãos** — elimina duplicidade pai/filho e dispensa somar 100.
3. Percentual validado = mesma fórmula usando 100% para serviço concluído (item 4) e 0% caso contrário — **[FATO] decidido em 02/12/2026: tudo ou nada**.
   Todos os irmãos que contam com peso 0 → média simples, sinalizada como "pesos não definidos" (**[FATO] decidido em 02/12/2026**).
4. Concluído (derivado) = `op_status=finished` ∧ (¬requires_inspection ∨ quality_status=approved).
5. Cliente só vê: obras vinculadas; nós/fotos/NC com `visible_to_client`; `project_updates` publicados; progresso do último snapshot publicado.

## Pendências
- ~~Regra exata do "percentual validado" (item 3).~~ Decidida em 02/12/2026.
- Confirmar se colaboradores têm perfis próprios (pergunta 6) — afeta `project_members`.

## Próximo passo
ADRs (etapa 4) e máquinas de estado detalhadas no backlog.

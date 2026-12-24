
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "attachment_links": {
                  Row: {
                    "attachment_id": string,"created_at": string,"created_by": string,"id": string,"organization_id": string,"project_id": string,"target_id": string,"target_type": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attachment_id": string,"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id": string,"project_id": string,"target_id": string,"target_type": string,"updated_at"?: string
                  }
                  Update: {
                    "attachment_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id"?: string,"project_id"?: string,"target_id"?: string,"target_type"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "attachment_links_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attachment_links_organization_id_project_id_attachment_id_fkey"
      columns: ["organization_id","project_id","attachment_id"]
isOneToOne: false
      referencedRelation: "attachments"
      referencedColumns: ["organization_id","project_id","id"]
    },{
      foreignKeyName: "attachment_links_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "attachment_links_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"attachment_locations": {
                  Row: {
                    "accuracy_m": number | null,"attachment_id": string,"created_at": string,"created_by": string,"latitude": number,"longitude": number,"organization_id": string,"project_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accuracy_m"?: number | null,"attachment_id": string,"created_at"?: string,"created_by"?: string,"latitude": number,"longitude": number,"organization_id": string,"project_id": string,"updated_at"?: string
                  }
                  Update: {
                    "accuracy_m"?: number | null,"attachment_id"?: string,"created_at"?: string,"created_by"?: string,"latitude"?: number,"longitude"?: number,"organization_id"?: string,"project_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "attachment_locations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attachment_locations_organization_id_project_id_attachment_fkey"
      columns: ["organization_id","project_id","attachment_id"]
isOneToOne: false
      referencedRelation: "attachments"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"attachments": {
                  Row: {
                    "author_id": string,"captured_at": string | null,"created_at": string,"created_by": string,"description": string | null,"height": number | null,"id": string,"is_hidden_work": boolean,"kind": Database["public"]['Enums']["attachment_kind"],"location_text": string | null,"mime": string,"organization_id": string,"original_key": string | null,"original_size_bytes": number | null,"project_id": string,"sha256_original": string,"sha256_stored": string,"size_bytes": number,"storage_key": string | null,"thumb_key": string | null,"thumb_size_bytes": number | null,"updated_at": string,"upload_status": Database["public"]['Enums']["attachment_upload_status"],"uploaded_at": string | null,"visible_to_client": boolean,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string,"captured_at"?: string | null,"created_at"?: string,"created_by"?: string,"description"?: string | null,"height"?: number | null,"id"?: string,"is_hidden_work"?: boolean,"kind"?: Database["public"]['Enums']["attachment_kind"],"location_text"?: string | null,"mime"?: string,"organization_id": string,"original_key"?: string | null,"original_size_bytes"?: number | null,"project_id": string,"sha256_original": string,"sha256_stored": string,"size_bytes": number,"storage_key"?: never,"thumb_key"?: string | null,"thumb_size_bytes"?: number | null,"updated_at"?: string,"upload_status"?: Database["public"]['Enums']["attachment_upload_status"],"uploaded_at"?: string | null,"visible_to_client"?: boolean,"width"?: number | null
                  }
                  Update: {
                    "author_id"?: string,"captured_at"?: string | null,"created_at"?: string,"created_by"?: string,"description"?: string | null,"height"?: number | null,"id"?: string,"is_hidden_work"?: boolean,"kind"?: Database["public"]['Enums']["attachment_kind"],"location_text"?: string | null,"mime"?: string,"organization_id"?: string,"original_key"?: string | null,"original_size_bytes"?: number | null,"project_id"?: string,"sha256_original"?: string,"sha256_stored"?: string,"size_bytes"?: number,"storage_key"?: never,"thumb_key"?: string | null,"thumb_size_bytes"?: number | null,"updated_at"?: string,"upload_status"?: Database["public"]['Enums']["attachment_upload_status"],"uploaded_at"?: string | null,"visible_to_client"?: boolean,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "attachments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attachments_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "attachments_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"at": string,"id": number,"new_data": Json | null,"old_data": Json | null,"organization_id": string | null,"row_id": string | null,"table_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"at"?: string,"id"?: never,"new_data"?: Json | null,"old_data"?: Json | null,"organization_id"?: string | null,"row_id"?: string | null,"table_name": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"at"?: string,"id"?: never,"new_data"?: Json | null,"old_data"?: Json | null,"organization_id"?: string | null,"row_id"?: string | null,"table_name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"clients": {
                  Row: {
                    "address": Json | null,"archived_at": string | null,"created_at": string,"created_by": string,"document_number_masked": string | null,"email": string | null,"id": string,"name": string,"notes": string | null,"organization_id": string,"person_type": Database["public"]['Enums']["person_type"],"phone": string | null,"profile_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: Json | null,"archived_at"?: string | null,"created_at"?: string,"created_by"?: string,"document_number_masked"?: string | null,"email"?: string | null,"id"?: string,"name": string,"notes"?: string | null,"organization_id": string,"person_type": Database["public"]['Enums']["person_type"],"phone"?: string | null,"profile_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "address"?: Json | null,"archived_at"?: string | null,"created_at"?: string,"created_by"?: string,"document_number_masked"?: string | null,"email"?: string | null,"id"?: string,"name"?: string,"notes"?: string | null,"organization_id"?: string,"person_type"?: Database["public"]['Enums']["person_type"],"phone"?: string | null,"profile_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "clients_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "clients_organization_id_profile_id_fkey"
      columns: ["organization_id","profile_id"]
isOneToOne: true
      referencedRelation: "organization_members"
      referencedColumns: ["organization_id","profile_id"]
    }
                  ]
                },"customer_acknowledgments": {
                  Row: {
                    "acknowledged_at": string,"client_id": string,"content_hash": string,"content_version": string,"created_at": string,"created_by": string,"id": string,"ip": unknown,"organization_id": string,"profile_id": string,"project_id": string,"project_update_id": string | null,"report_snapshot_id": string | null,"updated_at": string,"user_agent": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "acknowledged_at"?: string,"client_id": string,"content_hash": string,"content_version": string,"created_at"?: string,"created_by": string,"id"?: string,"ip"?: unknown,"organization_id": string,"profile_id": string,"project_id": string,"project_update_id"?: string | null,"report_snapshot_id"?: string | null,"updated_at"?: string,"user_agent"?: string | null
                  }
                  Update: {
                    "acknowledged_at"?: string,"client_id"?: string,"content_hash"?: string,"content_version"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"ip"?: unknown,"organization_id"?: string,"profile_id"?: string,"project_id"?: string,"project_update_id"?: string | null,"report_snapshot_id"?: string | null,"updated_at"?: string,"user_agent"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_acknowledgments_organization_id_project_id_client_fkey"
      columns: ["organization_id","project_id","client_id"]
isOneToOne: false
      referencedRelation: "project_clients"
      referencedColumns: ["organization_id","project_id","client_id"]
    },{
      foreignKeyName: "customer_acknowledgments_organization_id_project_id_projec_fkey"
      columns: ["organization_id","project_id","project_update_id"]
isOneToOne: false
      referencedRelation: "project_updates"
      referencedColumns: ["organization_id","project_id","id"]
    },{
      foreignKeyName: "customer_acknowledgments_organization_id_project_id_report_fkey"
      columns: ["organization_id","project_id","report_snapshot_id"]
isOneToOne: false
      referencedRelation: "report_snapshots"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"daily_report_addenda": {
                  Row: {
                    "author_name": string | null,"content_hash": string,"created_at": string,"created_by": string,"daily_report_id": string,"id": string,"organization_id": string,"project_id": string,"text": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_name"?: string | null,"content_hash": string,"created_at"?: string,"created_by"?: string,"daily_report_id": string,"id"?: string,"organization_id": string,"project_id": string,"text": string,"updated_at"?: string
                  }
                  Update: {
                    "author_name"?: string | null,"content_hash"?: string,"created_at"?: string,"created_by"?: string,"daily_report_id"?: string,"id"?: string,"organization_id"?: string,"project_id"?: string,"text"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "daily_report_addenda_organization_id_project_id_daily_repo_fkey"
      columns: ["organization_id","project_id","daily_report_id"]
isOneToOne: false
      referencedRelation: "daily_reports"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"daily_report_entries": {
                  Row: {
                    "created_at": string,"created_by": string,"daily_report_id": string,"id": string,"organization_id": string,"own_or_third": Database["public"]['Enums']["daily_report_workforce_kind"],"project_id": string,"quantity": number,"role_name": string,"type": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"daily_report_id": string,"id"?: string,"organization_id": string,"own_or_third": Database["public"]['Enums']["daily_report_workforce_kind"],"project_id": string,"quantity": number,"role_name": string,"type"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"daily_report_id"?: string,"id"?: string,"organization_id"?: string,"own_or_third"?: Database["public"]['Enums']["daily_report_workforce_kind"],"project_id"?: string,"quantity"?: number,"role_name"?: string,"type"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "daily_report_entries_organization_id_project_id_daily_repo_fkey"
      columns: ["organization_id","project_id","daily_report_id"]
isOneToOne: false
      referencedRelation: "daily_reports"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"daily_report_photos": {
                  Row: {
                    "attachment_id": string,"created_at": string,"created_by": string,"daily_report_id": string,"id": string,"organization_id": string,"project_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attachment_id": string,"created_at"?: string,"created_by"?: string,"daily_report_id": string,"id"?: string,"organization_id": string,"project_id": string,"updated_at"?: string
                  }
                  Update: {
                    "attachment_id"?: string,"created_at"?: string,"created_by"?: string,"daily_report_id"?: string,"id"?: string,"organization_id"?: string,"project_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "daily_report_photos_organization_id_project_id_daily_repor_fkey"
      columns: ["organization_id","project_id","daily_report_id"]
isOneToOne: false
      referencedRelation: "daily_reports"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"daily_report_services": {
                  Row: {
                    "created_at": string,"created_by": string,"daily_report_id": string,"id": string,"node_name": string,"note": string | null,"organization_id": string,"project_id": string,"updated_at": string,"wbs_node_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"daily_report_id": string,"id"?: string,"node_name": string,"note"?: string | null,"organization_id": string,"project_id": string,"updated_at"?: string,"wbs_node_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"daily_report_id"?: string,"id"?: string,"node_name"?: string,"note"?: string | null,"organization_id"?: string,"project_id"?: string,"updated_at"?: string,"wbs_node_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "daily_report_services_organization_id_project_id_daily_rep_fkey"
      columns: ["organization_id","project_id","daily_report_id"]
isOneToOne: false
      referencedRelation: "daily_reports"
      referencedColumns: ["organization_id","project_id","id"]
    },{
      foreignKeyName: "daily_report_services_organization_id_project_id_wbs_node__fkey"
      columns: ["organization_id","project_id","wbs_node_id"]
isOneToOne: false
      referencedRelation: "wbs_nodes"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"daily_reports": {
                  Row: {
                    "afternoon_note": string | null,"closed_at": string | null,"closed_by": string | null,"closed_by_name": string | null,"content_hash": string | null,"created_at": string,"created_by": string,"id": string,"materials_note": string | null,"morning_note": string | null,"next_day_plan": string | null,"no_activity": boolean,"occurrences_note": string | null,"organization_id": string,"pending_note": string | null,"prev_chain_hash": string | null,"project_id": string,"report_date": string,"revision": number,"status": Database["public"]['Enums']["daily_report_status"],"updated_at": string,"visits_note": string | null,"weather_afternoon": Database["public"]['Enums']["daily_report_weather"] | null,"weather_morning": Database["public"]['Enums']["daily_report_weather"] | null,"workable_afternoon": boolean | null,"workable_morning": boolean | null
                  }
                  ComputedFields: never
                  Insert: {
                    "afternoon_note"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"closed_by_name"?: string | null,"content_hash"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"materials_note"?: string | null,"morning_note"?: string | null,"next_day_plan"?: string | null,"no_activity"?: boolean,"occurrences_note"?: string | null,"organization_id": string,"pending_note"?: string | null,"prev_chain_hash"?: string | null,"project_id": string,"report_date": string,"revision"?: number,"status"?: Database["public"]['Enums']["daily_report_status"],"updated_at"?: string,"visits_note"?: string | null,"weather_afternoon"?: Database["public"]['Enums']["daily_report_weather"] | null,"weather_morning"?: Database["public"]['Enums']["daily_report_weather"] | null,"workable_afternoon"?: boolean | null,"workable_morning"?: boolean | null
                  }
                  Update: {
                    "afternoon_note"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"closed_by_name"?: string | null,"content_hash"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"materials_note"?: string | null,"morning_note"?: string | null,"next_day_plan"?: string | null,"no_activity"?: boolean,"occurrences_note"?: string | null,"organization_id"?: string,"pending_note"?: string | null,"prev_chain_hash"?: string | null,"project_id"?: string,"report_date"?: string,"revision"?: number,"status"?: Database["public"]['Enums']["daily_report_status"],"updated_at"?: string,"visits_note"?: string | null,"weather_afternoon"?: Database["public"]['Enums']["daily_report_weather"] | null,"weather_morning"?: Database["public"]['Enums']["daily_report_weather"] | null,"workable_afternoon"?: boolean | null,"workable_morning"?: boolean | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "daily_reports_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "daily_reports_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "daily_reports_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"data_exports": {
                  Row: {
                    "cleanup_claimed_at": string | null,"created_at": string,"created_by": string,"error_message": string | null,"expires_at": string | null,"files_removed_at": string | null,"finished_at": string | null,"id": string,"last_links_at": string | null,"last_links_by": string | null,"lease": string | null,"lease_until": string | null,"links_in_window": number,"links_window_start": string | null,"organization_id": string,"parts": NonNullable<Json>,"started_at": string | null,"status": Database["public"]['Enums']["data_export_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cleanup_claimed_at"?: string | null,"created_at"?: string,"created_by"?: string,"error_message"?: string | null,"expires_at"?: string | null,"files_removed_at"?: string | null,"finished_at"?: string | null,"id"?: string,"last_links_at"?: string | null,"last_links_by"?: string | null,"lease"?: string | null,"lease_until"?: string | null,"links_in_window"?: number,"links_window_start"?: string | null,"organization_id": string,"parts"?: NonNullable<Json>,"started_at"?: string | null,"status"?: Database["public"]['Enums']["data_export_status"],"updated_at"?: string
                  }
                  Update: {
                    "cleanup_claimed_at"?: string | null,"created_at"?: string,"created_by"?: string,"error_message"?: string | null,"expires_at"?: string | null,"files_removed_at"?: string | null,"finished_at"?: string | null,"id"?: string,"last_links_at"?: string | null,"last_links_by"?: string | null,"lease"?: string | null,"lease_until"?: string | null,"links_in_window"?: number,"links_window_start"?: string | null,"organization_id"?: string,"parts"?: NonNullable<Json>,"started_at"?: string | null,"status"?: Database["public"]['Enums']["data_export_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "data_exports_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"document_versions": {
                  Row: {
                    "attachment_id": string,"created_at": string,"created_by": string,"document_id": string,"id": string,"notes": string | null,"organization_id": string,"project_id": string,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "attachment_id": string,"created_at"?: string,"created_by"?: string,"document_id": string,"id"?: string,"notes"?: string | null,"organization_id": string,"project_id": string,"updated_at"?: string,"version": number
                  }
                  Update: {
                    "attachment_id"?: string,"created_at"?: string,"created_by"?: string,"document_id"?: string,"id"?: string,"notes"?: string | null,"organization_id"?: string,"project_id"?: string,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_versions_document_fk"
      columns: ["organization_id","project_id","document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["organization_id","project_id","id"]
    },{
      foreignKeyName: "document_versions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_versions_organization_id_project_id_attachment_id_fkey"
      columns: ["organization_id","project_id","attachment_id"]
isOneToOne: false
      referencedRelation: "attachments"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"documents": {
                  Row: {
                    "archived_at": string | null,"category": Database["public"]['Enums']["document_category"],"created_at": string,"created_by": string,"id": string,"organization_id": string,"project_id": string,"published_at": string | null,"published_version_id": string | null,"title": string,"updated_at": string,"visible_to_client": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"category": Database["public"]['Enums']["document_category"],"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id": string,"project_id": string,"published_at"?: string | null,"published_version_id"?: string | null,"title": string,"updated_at"?: string,"visible_to_client"?: boolean
                  }
                  Update: {
                    "archived_at"?: string | null,"category"?: Database["public"]['Enums']["document_category"],"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id"?: string,"project_id"?: string,"published_at"?: string | null,"published_version_id"?: string | null,"title"?: string,"updated_at"?: string,"visible_to_client"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "documents_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "documents_published_version_fk"
      columns: ["organization_id","project_id","id","published_version_id"]
isOneToOne: false
      referencedRelation: "document_versions"
      referencedColumns: ["organization_id","project_id","document_id","id"]
    }
                  ]
                },"inspection_answers": {
                  Row: {
                    "answer": Database["public"]['Enums']["inspection_answer"],"created_at": string,"created_by": string | null,"id": string,"inspection_id": string,"item_id": string,"justification": string | null,"organization_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answer": Database["public"]['Enums']["inspection_answer"],"created_at"?: string,"created_by"?: string | null,"id"?: string,"inspection_id": string,"item_id": string,"justification"?: string | null,"organization_id": string,"updated_at"?: string
                  }
                  Update: {
                    "answer"?: Database["public"]['Enums']["inspection_answer"],"created_at"?: string,"created_by"?: string | null,"id"?: string,"inspection_id"?: string,"item_id"?: string,"justification"?: string | null,"organization_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inspection_answers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inspection_answers_organization_id_inspection_id_fkey"
      columns: ["organization_id","inspection_id"]
isOneToOne: false
      referencedRelation: "inspections"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "inspection_answers_organization_id_item_id_fkey"
      columns: ["organization_id","item_id"]
isOneToOne: false
      referencedRelation: "inspection_template_items"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"inspection_photos": {
                  Row: {
                    "attachment_id": string,"created_at": string,"created_by": string,"id": string,"inspection_id": string,"item_id": string | null,"organization_id": string,"project_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attachment_id": string,"created_at"?: string,"created_by"?: string,"id"?: string,"inspection_id": string,"item_id"?: string | null,"organization_id": string,"project_id": string,"updated_at"?: string
                  }
                  Update: {
                    "attachment_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"inspection_id"?: string,"item_id"?: string | null,"organization_id"?: string,"project_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inspection_photos_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inspection_photos_organization_id_inspection_id_fkey"
      columns: ["organization_id","inspection_id"]
isOneToOne: false
      referencedRelation: "inspections"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "inspection_photos_organization_id_item_id_fkey"
      columns: ["organization_id","item_id"]
isOneToOne: false
      referencedRelation: "inspection_template_items"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "inspection_photos_organization_id_project_id_attachment_id_fkey"
      columns: ["organization_id","project_id","attachment_id"]
isOneToOne: false
      referencedRelation: "attachments"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"inspection_template_items": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"organization_id": string,"position": number,"required": boolean,"requires_photo": boolean,"text": string,"updated_at": string,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"position": number,"required"?: boolean,"requires_photo"?: boolean,"text": string,"updated_at"?: string,"version_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"position"?: number,"required"?: boolean,"requires_photo"?: boolean,"text"?: string,"updated_at"?: string,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inspection_template_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inspection_template_items_organization_id_version_id_fkey"
      columns: ["organization_id","version_id"]
isOneToOne: false
      referencedRelation: "inspection_template_versions"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"inspection_template_versions": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"organization_id": string,"published_at": string | null,"published_by": string | null,"template_id": string,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"published_at"?: string | null,"published_by"?: string | null,"template_id": string,"updated_at"?: string,"version": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"published_at"?: string | null,"published_by"?: string | null,"template_id"?: string,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "inspection_template_versions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inspection_template_versions_organization_id_template_id_fkey"
      columns: ["organization_id","template_id"]
isOneToOne: false
      referencedRelation: "inspection_templates"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"inspection_templates": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string | null,"id": string,"is_demo": boolean,"name": string,"organization_id": string,"service_category": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_demo"?: boolean,"name": string,"organization_id": string,"service_category"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_demo"?: boolean,"name"?: string,"organization_id"?: string,"service_category"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inspection_templates_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"inspections": {
                  Row: {
                    "attempt": number,"chain_hash": string | null,"content_hash": string | null,"created_at": string,"created_by": string,"id": string,"notes": string | null,"organization_id": string,"payload": Json | null,"previous_inspection_id": string | null,"project_id": string,"reason": string | null,"result_at": string | null,"result_by": string | null,"status": Database["public"]['Enums']["inspection_status"],"template_version_id": string,"updated_at": string,"wbs_node_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt": number,"chain_hash"?: string | null,"content_hash"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"notes"?: string | null,"organization_id": string,"payload"?: Json | null,"previous_inspection_id"?: string | null,"project_id": string,"reason"?: string | null,"result_at"?: string | null,"result_by"?: string | null,"status"?: Database["public"]['Enums']["inspection_status"],"template_version_id": string,"updated_at"?: string,"wbs_node_id": string
                  }
                  Update: {
                    "attempt"?: number,"chain_hash"?: string | null,"content_hash"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"notes"?: string | null,"organization_id"?: string,"payload"?: Json | null,"previous_inspection_id"?: string | null,"project_id"?: string,"reason"?: string | null,"result_at"?: string | null,"result_by"?: string | null,"status"?: Database["public"]['Enums']["inspection_status"],"template_version_id"?: string,"updated_at"?: string,"wbs_node_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inspections_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inspections_organization_id_project_id_wbs_node_id_fkey"
      columns: ["organization_id","project_id","wbs_node_id"]
isOneToOne: false
      referencedRelation: "wbs_nodes"
      referencedColumns: ["organization_id","project_id","id"]
    },{
      foreignKeyName: "inspections_organization_id_template_version_id_fkey"
      columns: ["organization_id","template_version_id"]
isOneToOne: false
      referencedRelation: "inspection_template_versions"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "inspections_previous_inspection_id_fkey"
      columns: ["previous_inspection_id"]
isOneToOne: false
      referencedRelation: "inspections"
      referencedColumns: ["id"]
    }
                  ]
                },"integrity_ledger": {
                  Row: {
                    "at": string,"chain_hash": string,"content_hash": string,"entity": string,"entity_id": string,"id": number,"organization_id": string,"prev_hash": string,"seq": number
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"chain_hash": string,"content_hash": string,"entity": string,"entity_id": string,"id"?: never,"organization_id": string,"prev_hash": string,"seq": number
                  }
                  Update: {
                    "at"?: string,"chain_hash"?: string,"content_hash"?: string,"entity"?: string,"entity_id"?: string,"id"?: never,"organization_id"?: string,"prev_hash"?: string,"seq"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "integrity_ledger_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "can_validate": boolean,"client_id": string | null,"created_at": string,"created_by": string,"email": string,"expires_at": string,"id": string,"organization_id": string,"revoked_at": string | null,"role": Database["public"]['Enums']["member_role"],"token_hash": string,"updated_at": string,"used_at": string | null,"used_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "can_validate"?: boolean,"client_id"?: string | null,"created_at"?: string,"created_by"?: string,"email": string,"expires_at": string,"id"?: string,"organization_id": string,"revoked_at"?: string | null,"role": Database["public"]['Enums']["member_role"],"token_hash": string,"updated_at"?: string,"used_at"?: string | null,"used_by"?: string | null
                  }
                  Update: {
                    "can_validate"?: boolean,"client_id"?: string | null,"created_at"?: string,"created_by"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"organization_id"?: string,"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["member_role"],"token_hash"?: string,"updated_at"?: string,"used_at"?: string | null,"used_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_c01_client_fk"
      columns: ["organization_id","client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "invitations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"legal_documents": {
                  Row: {
                    "content": string,"content_hash": string,"id": string,"is_draft": boolean,"kind": Database["public"]['Enums']["legal_document_kind"],"published_at": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content": string,"content_hash"?: string,"id"?: string,"is_draft"?: boolean,"kind": Database["public"]['Enums']["legal_document_kind"],"published_at"?: string,"version": string
                  }
                  Update: {
                    "content"?: string,"content_hash"?: string,"id"?: string,"is_draft"?: boolean,"kind"?: Database["public"]['Enums']["legal_document_kind"],"published_at"?: string,"version"?: string
                  }
                  Relationships: [
                    
                  ]
                },"nonconformities": {
                  Row: {
                    "closed_at": string | null,"closed_by": string | null,"corrective_action": string | null,"created_at": string,"created_by": string,"description": string | null,"due_on": string | null,"id": string,"inspection_id": string | null,"organization_id": string,"origin": Database["public"]['Enums']["nc_origin"],"probable_cause": string | null,"project_id": string,"responsible_id": string | null,"severity": Database["public"]['Enums']["nc_severity"],"status": Database["public"]['Enums']["nc_status"],"title": string,"updated_at": string,"visible_to_client": boolean,"wbs_node_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"closed_by"?: string | null,"corrective_action"?: string | null,"created_at"?: string,"created_by"?: string,"description"?: string | null,"due_on"?: string | null,"id"?: string,"inspection_id"?: string | null,"organization_id": string,"origin": Database["public"]['Enums']["nc_origin"],"probable_cause"?: string | null,"project_id": string,"responsible_id"?: string | null,"severity"?: Database["public"]['Enums']["nc_severity"],"status"?: Database["public"]['Enums']["nc_status"],"title": string,"updated_at"?: string,"visible_to_client"?: boolean,"wbs_node_id"?: string | null
                  }
                  Update: {
                    "closed_at"?: string | null,"closed_by"?: string | null,"corrective_action"?: string | null,"created_at"?: string,"created_by"?: string,"description"?: string | null,"due_on"?: string | null,"id"?: string,"inspection_id"?: string | null,"organization_id"?: string,"origin"?: Database["public"]['Enums']["nc_origin"],"probable_cause"?: string | null,"project_id"?: string,"responsible_id"?: string | null,"severity"?: Database["public"]['Enums']["nc_severity"],"status"?: Database["public"]['Enums']["nc_status"],"title"?: string,"updated_at"?: string,"visible_to_client"?: boolean,"wbs_node_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "nonconformities_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "nonconformities_organization_id_inspection_id_fkey"
      columns: ["organization_id","inspection_id"]
isOneToOne: false
      referencedRelation: "inspections"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "nonconformities_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "nonconformities_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "nonconformities_organization_id_project_id_wbs_node_id_fkey"
      columns: ["organization_id","project_id","wbs_node_id"]
isOneToOne: false
      referencedRelation: "wbs_nodes"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"nonconformity_photos": {
                  Row: {
                    "attachment_id": string,"created_at": string,"created_by": string,"id": string,"nonconformity_id": string,"organization_id": string,"project_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attachment_id": string,"created_at"?: string,"created_by"?: string,"id"?: string,"nonconformity_id": string,"organization_id": string,"project_id": string,"updated_at"?: string
                  }
                  Update: {
                    "attachment_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"nonconformity_id"?: string,"organization_id"?: string,"project_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "nonconformity_photos_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "nonconformity_photos_organization_id_nonconformity_id_fkey"
      columns: ["organization_id","nonconformity_id"]
isOneToOne: false
      referencedRelation: "nonconformities"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "nonconformity_photos_organization_id_project_id_attachment_fkey"
      columns: ["organization_id","project_id","attachment_id"]
isOneToOne: false
      referencedRelation: "attachments"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"organization_members": {
                  Row: {
                    "can_manage_users": boolean,"can_publish": boolean,"can_validate": boolean,"created_at": string,"created_by": string,"id": string,"organization_id": string,"profile_id": string,"role": Database["public"]['Enums']["member_role"],"status": Database["public"]['Enums']["member_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "can_manage_users"?: boolean,"can_publish"?: boolean,"can_validate"?: boolean,"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id": string,"profile_id": string,"role": Database["public"]['Enums']["member_role"],"status"?: Database["public"]['Enums']["member_status"],"updated_at"?: string
                  }
                  Update: {
                    "can_manage_users"?: boolean,"can_publish"?: boolean,"can_validate"?: boolean,"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id"?: string,"profile_id"?: string,"role"?: Database["public"]['Enums']["member_role"],"status"?: Database["public"]['Enums']["member_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organization_members_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organization_members_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "archived_at": string | null,"brand_color": string | null,"cnpj": string | null,"created_at": string,"created_by": string,"id": string,"legal_name": string | null,"logo_path": string | null,"name": string,"settings": NonNullable<Json>,"suspended_at": string | null,"suspended_reason": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"brand_color"?: string | null,"cnpj"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"legal_name"?: string | null,"logo_path"?: string | null,"name": string,"settings"?: NonNullable<Json>,"suspended_at"?: string | null,"suspended_reason"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"brand_color"?: string | null,"cnpj"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"legal_name"?: string | null,"logo_path"?: string | null,"name"?: string,"settings"?: NonNullable<Json>,"suspended_at"?: string | null,"suspended_reason"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_announcements": {
                  Row: {
                    "archived_at": string | null,"body": string,"created_at": string,"created_by": string,"ends_at": string | null,"id": string,"level": string,"starts_at": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"body": string,"created_at"?: string,"created_by"?: string,"ends_at"?: string | null,"id"?: string,"level"?: string,"starts_at"?: string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"body"?: string,"created_at"?: string,"created_by"?: string,"ends_at"?: string | null,"id"?: string,"level"?: string,"starts_at"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "council_number": string | null,"council_uf": string | null,"created_at": string,"full_name": string,"id": string,"phone": string | null,"professional_council": Database["public"]['Enums']["professional_council"] | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "council_number"?: string | null,"council_uf"?: string | null,"created_at"?: string,"full_name"?: string,"id": string,"phone"?: string | null,"professional_council"?: Database["public"]['Enums']["professional_council"] | null,"updated_at"?: string
                  }
                  Update: {
                    "council_number"?: string | null,"council_uf"?: string | null,"created_at"?: string,"full_name"?: string,"id"?: string,"phone"?: string | null,"professional_council"?: Database["public"]['Enums']["professional_council"] | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"progress_entries": {
                  Row: {
                    "client_created_at": string | null,"client_entry_id": string | null,"created_at": string,"created_by": string,"executed_qty_after": number | null,"executed_qty_before": number | null,"id": string,"justification": string | null,"organization_id": string,"percent_after": number,"percent_before": number,"project_id": string,"source": Database["public"]['Enums']["progress_source"],"updated_at": string,"wbs_node_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_created_at"?: string | null,"client_entry_id"?: string | null,"created_at"?: string,"created_by"?: string,"executed_qty_after"?: number | null,"executed_qty_before"?: number | null,"id"?: string,"justification"?: string | null,"organization_id": string,"percent_after": number,"percent_before": number,"project_id": string,"source": Database["public"]['Enums']["progress_source"],"updated_at"?: string,"wbs_node_id": string
                  }
                  Update: {
                    "client_created_at"?: string | null,"client_entry_id"?: string | null,"created_at"?: string,"created_by"?: string,"executed_qty_after"?: number | null,"executed_qty_before"?: number | null,"id"?: string,"justification"?: string | null,"organization_id"?: string,"percent_after"?: number,"percent_before"?: number,"project_id"?: string,"source"?: Database["public"]['Enums']["progress_source"],"updated_at"?: string,"wbs_node_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "progress_entries_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "progress_entries_organization_id_project_id_wbs_node_id_fkey"
      columns: ["organization_id","project_id","wbs_node_id"]
isOneToOne: false
      referencedRelation: "wbs_nodes"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"progress_snapshots": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"kind": Database["public"]['Enums']["progress_snapshot_kind"],"organization_id": string,"physical_percent": number | null,"project_id": string,"published": boolean,"published_at": string | null,"published_by": string | null,"taken_at": string,"tree": NonNullable<Json>,"updated_at": string,"validated_percent": number | null,"weights_defaulted": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["progress_snapshot_kind"],"organization_id": string,"physical_percent"?: number | null,"project_id": string,"published"?: boolean,"published_at"?: string | null,"published_by"?: string | null,"taken_at"?: string,"tree": NonNullable<Json>,"updated_at"?: string,"validated_percent"?: number | null,"weights_defaulted"?: boolean
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["progress_snapshot_kind"],"organization_id"?: string,"physical_percent"?: number | null,"project_id"?: string,"published"?: boolean,"published_at"?: string | null,"published_by"?: string | null,"taken_at"?: string,"tree"?: NonNullable<Json>,"updated_at"?: string,"validated_percent"?: number | null,"weights_defaulted"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "progress_snapshots_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "progress_snapshots_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "progress_snapshots_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"project_clients": {
                  Row: {
                    "archived_at": string | null,"can_acknowledge": boolean,"client_id": string,"created_at": string,"created_by": string,"id": string,"organization_id": string,"project_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"can_acknowledge"?: boolean,"client_id": string,"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id": string,"project_id": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"can_acknowledge"?: boolean,"client_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id"?: string,"project_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_clients_organization_id_client_id_fkey"
      columns: ["organization_id","client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "project_clients_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_clients_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "project_clients_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"project_members": {
                  Row: {
                    "archived_at": string | null,"can_publish": boolean,"can_update_services": boolean,"created_at": string,"created_by": string,"id": string,"organization_id": string,"profile_id": string,"project_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"can_publish"?: boolean,"can_update_services"?: boolean,"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id": string,"profile_id": string,"project_id": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"can_publish"?: boolean,"can_update_services"?: boolean,"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id"?: string,"profile_id"?: string,"project_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_members_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_members_organization_id_profile_id_fkey"
      columns: ["organization_id","profile_id"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["organization_id","profile_id"]
    },{
      foreignKeyName: "project_members_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "project_members_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"project_updates": {
                  Row: {
                    "archived_at": string | null,"author_id": string,"body": string,"created_at": string,"created_by": string,"id": string,"organization_id": string,"project_id": string,"published_at": string | null,"title": string,"type": Database["public"]['Enums']["project_update_type"],"updated_at": string,"wbs_node_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"author_id"?: string,"body": string,"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id": string,"project_id": string,"published_at"?: string | null,"title": string,"type": Database["public"]['Enums']["project_update_type"],"updated_at"?: string,"wbs_node_id"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"author_id"?: string,"body"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"organization_id"?: string,"project_id"?: string,"published_at"?: string | null,"title"?: string,"type"?: Database["public"]['Enums']["project_update_type"],"updated_at"?: string,"wbs_node_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_updates_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_updates_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "project_updates_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "project_updates_organization_id_project_id_wbs_node_id_fkey"
      columns: ["organization_id","project_id","wbs_node_id"]
isOneToOne: false
      referencedRelation: "wbs_nodes"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "actual_end": string | null,"actual_start": string | null,"address": NonNullable<Json>,"approved_on": string | null,"approved_project": boolean,"archived_at": string | null,"built_area": number | null,"client_visibility": NonNullable<Json>,"cno": string | null,"code": string,"contract_mode": Database["public"]['Enums']["contract_mode"],"created_at": string,"created_by": string,"description": string | null,"financed": boolean,"financing_agent": string | null,"handover_on": string | null,"id": string,"name": string,"organization_id": string,"permit_expires_on": string | null,"permit_number": string | null,"planned_end": string | null,"planned_start": string | null,"property_registration": string | null,"status": Database["public"]['Enums']["project_status"],"type": Database["public"]['Enums']["project_type"],"updated_at": string,"warranty_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actual_end"?: string | null,"actual_start"?: string | null,"address"?: NonNullable<Json>,"approved_on"?: string | null,"approved_project"?: boolean,"archived_at"?: string | null,"built_area"?: number | null,"client_visibility"?: NonNullable<Json>,"cno"?: string | null,"code": string,"contract_mode": Database["public"]['Enums']["contract_mode"],"created_at"?: string,"created_by"?: string,"description"?: string | null,"financed"?: boolean,"financing_agent"?: string | null,"handover_on"?: string | null,"id"?: string,"name": string,"organization_id": string,"permit_expires_on"?: string | null,"permit_number"?: string | null,"planned_end"?: string | null,"planned_start"?: string | null,"property_registration"?: string | null,"status"?: Database["public"]['Enums']["project_status"],"type": Database["public"]['Enums']["project_type"],"updated_at"?: string,"warranty_until"?: string | null
                  }
                  Update: {
                    "actual_end"?: string | null,"actual_start"?: string | null,"address"?: NonNullable<Json>,"approved_on"?: string | null,"approved_project"?: boolean,"archived_at"?: string | null,"built_area"?: number | null,"client_visibility"?: NonNullable<Json>,"cno"?: string | null,"code"?: string,"contract_mode"?: Database["public"]['Enums']["contract_mode"],"created_at"?: string,"created_by"?: string,"description"?: string | null,"financed"?: boolean,"financing_agent"?: string | null,"handover_on"?: string | null,"id"?: string,"name"?: string,"organization_id"?: string,"permit_expires_on"?: string | null,"permit_number"?: string | null,"planned_end"?: string | null,"planned_start"?: string | null,"property_registration"?: string | null,"status"?: Database["public"]['Enums']["project_status"],"type"?: Database["public"]['Enums']["project_type"],"updated_at"?: string,"warranty_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"report_snapshots": {
                  Row: {
                    "content_hash": string,"created_at": string,"created_by": string,"data": NonNullable<Json>,"generated_at": string | null,"id": string,"kind": string,"organization_id": string,"pdf_sha256": string | null,"pdf_size_bytes": number | null,"period_end": string,"period_start": string,"project_id": string,"publish_to_client": boolean,"updated_at": string,"withdrawn_at": string | null,"withdrawn_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "content_hash": string,"created_at"?: string,"created_by": string,"data": NonNullable<Json>,"generated_at"?: string | null,"id": string,"kind": string,"organization_id": string,"pdf_sha256"?: string | null,"pdf_size_bytes"?: number | null,"period_end": string,"period_start": string,"project_id": string,"publish_to_client": boolean,"updated_at"?: string,"withdrawn_at"?: string | null,"withdrawn_by"?: string | null
                  }
                  Update: {
                    "content_hash"?: string,"created_at"?: string,"created_by"?: string,"data"?: NonNullable<Json>,"generated_at"?: string | null,"id"?: string,"kind"?: string,"organization_id"?: string,"pdf_sha256"?: string | null,"pdf_size_bytes"?: number | null,"period_end"?: string,"period_start"?: string,"project_id"?: string,"publish_to_client"?: boolean,"updated_at"?: string,"withdrawn_at"?: string | null,"withdrawn_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "report_snapshots_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "report_snapshots_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"shared_links": {
                  Row: {
                    "access_count": number,"created_at": string,"created_by": string,"expires_at": string,"id": string,"organization_id": string,"project_id": string,"report_snapshot_id": string,"revoked_at": string | null,"token_hash": string,"updated_at": string,"window_count": number,"window_started_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "access_count"?: number,"created_at"?: string,"created_by": string,"expires_at": string,"id"?: string,"organization_id": string,"project_id": string,"report_snapshot_id": string,"revoked_at"?: string | null,"token_hash": string,"updated_at"?: string,"window_count"?: number,"window_started_at"?: string
                  }
                  Update: {
                    "access_count"?: number,"created_at"?: string,"created_by"?: string,"expires_at"?: string,"id"?: string,"organization_id"?: string,"project_id"?: string,"report_snapshot_id"?: string,"revoked_at"?: string | null,"token_hash"?: string,"updated_at"?: string,"window_count"?: number,"window_started_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shared_links_organization_id_project_id_report_snapshot_id_fkey"
      columns: ["organization_id","project_id","report_snapshot_id"]
isOneToOne: false
      referencedRelation: "report_snapshots"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"status_history": {
                  Row: {
                    "client_op_id": string | null,"created_at": string,"created_by": string | null,"entity": string,"entity_id": string,"field": string,"from_value": string | null,"id": string,"organization_id": string,"project_id": string,"reason": string | null,"to_value": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_op_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"entity": string,"entity_id": string,"field": string,"from_value"?: string | null,"id"?: string,"organization_id": string,"project_id": string,"reason"?: string | null,"to_value": string,"updated_at"?: string
                  }
                  Update: {
                    "client_op_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"entity"?: string,"entity_id"?: string,"field"?: string,"from_value"?: string | null,"id"?: string,"organization_id"?: string,"project_id"?: string,"reason"?: string | null,"to_value"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "status_history_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "status_history_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "status_history_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"technical_responsibilities": {
                  Row: {
                    "activities": (Database["public"]['Enums']["technical_activity"])[],"closed_on": string | null,"council": Database["public"]['Enums']["professional_council"],"created_at": string,"created_by": string,"document_version_id": string | null,"id": string,"number": string,"organization_id": string,"parent_id": string | null,"professional_name": string,"profile_id": string | null,"project_id": string,"registered_on": string,"status": Database["public"]['Enums']["technical_responsibility_status"],"type": Database["public"]['Enums']["technical_responsibility_type"],"uf": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activities": (Database["public"]['Enums']["technical_activity"])[],"closed_on"?: string | null,"council": Database["public"]['Enums']["professional_council"],"created_at"?: string,"created_by"?: string,"document_version_id"?: string | null,"id"?: string,"number": string,"organization_id": string,"parent_id"?: string | null,"professional_name": string,"profile_id"?: string | null,"project_id": string,"registered_on": string,"status"?: Database["public"]['Enums']["technical_responsibility_status"],"type": Database["public"]['Enums']["technical_responsibility_type"],"uf": string,"updated_at"?: string
                  }
                  Update: {
                    "activities"?: (Database["public"]['Enums']["technical_activity"])[],"closed_on"?: string | null,"council"?: Database["public"]['Enums']["professional_council"],"created_at"?: string,"created_by"?: string,"document_version_id"?: string | null,"id"?: string,"number"?: string,"organization_id"?: string,"parent_id"?: string | null,"professional_name"?: string,"profile_id"?: string | null,"project_id"?: string,"registered_on"?: string,"status"?: Database["public"]['Enums']["technical_responsibility_status"],"type"?: Database["public"]['Enums']["technical_responsibility_type"],"uf"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "technical_responsibilities_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "technical_responsibilities_organization_id_profile_id_fkey"
      columns: ["organization_id","profile_id"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["organization_id","profile_id"]
    },{
      foreignKeyName: "technical_responsibilities_organization_id_project_id_docu_fkey"
      columns: ["organization_id","project_id","document_version_id"]
isOneToOne: false
      referencedRelation: "document_versions"
      referencedColumns: ["organization_id","project_id","id"]
    },{
      foreignKeyName: "technical_responsibilities_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "technical_responsibilities_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "technical_responsibilities_organization_id_project_id_pare_fkey"
      columns: ["organization_id","project_id","parent_id"]
isOneToOne: false
      referencedRelation: "technical_responsibilities"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                },"terms_acceptances": {
                  Row: {
                    "accepted_at": string,"chain_hash": string,"content_hash": string,"created_at": string,"created_by": string,"id": string,"ip": unknown,"legal_document_id": string,"organization_id": string,"profile_id": string,"updated_at": string,"user_agent": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string,"chain_hash": string,"content_hash": string,"created_at"?: string,"created_by"?: string,"id"?: string,"ip"?: unknown,"legal_document_id": string,"organization_id": string,"profile_id": string,"updated_at"?: string,"user_agent"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string,"chain_hash"?: string,"content_hash"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"ip"?: unknown,"legal_document_id"?: string,"organization_id"?: string,"profile_id"?: string,"updated_at"?: string,"user_agent"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "terms_acceptances_legal_document_id_fkey"
      columns: ["legal_document_id"]
isOneToOne: false
      referencedRelation: "legal_documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "terms_acceptances_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "terms_acceptances_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"wbs_nodes": {
                  Row: {
                    "active": boolean,"actual_end": string | null,"actual_start": string | null,"created_at": string,"created_by": string,"description": string | null,"executed_qty": number | null,"id": string,"is_hidden_work": boolean | null,"kind": Database["public"]['Enums']["wbs_node_kind"],"measurement_method": Database["public"]['Enums']["measurement_method"] | null,"name": string,"op_status": Database["public"]['Enums']["service_op_status"] | null,"organization_id": string,"parent_id": string | null,"path": unknown,"percent": number | null,"planned_end": string | null,"planned_qty": number | null,"planned_start": string | null,"position": number,"priority": number | null,"project_id": string,"quality_status": Database["public"]['Enums']["service_quality_status"] | null,"requires_inspection": boolean | null,"responsible_id": string | null,"unit": string | null,"updated_at": string,"visible_to_client": boolean,"weight": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"actual_end"?: string | null,"actual_start"?: string | null,"created_at"?: string,"created_by"?: string,"description"?: string | null,"executed_qty"?: number | null,"id"?: string,"is_hidden_work"?: boolean | null,"kind": Database["public"]['Enums']["wbs_node_kind"],"measurement_method"?: Database["public"]['Enums']["measurement_method"] | null,"name": string,"op_status"?: Database["public"]['Enums']["service_op_status"] | null,"organization_id": string,"parent_id"?: string | null,"path"?: unknown,"percent"?: number | null,"planned_end"?: string | null,"planned_qty"?: number | null,"planned_start"?: string | null,"position"?: number,"priority"?: number | null,"project_id": string,"quality_status"?: Database["public"]['Enums']["service_quality_status"] | null,"requires_inspection"?: boolean | null,"responsible_id"?: string | null,"unit"?: string | null,"updated_at"?: string,"visible_to_client"?: boolean,"weight"?: number
                  }
                  Update: {
                    "active"?: boolean,"actual_end"?: string | null,"actual_start"?: string | null,"created_at"?: string,"created_by"?: string,"description"?: string | null,"executed_qty"?: number | null,"id"?: string,"is_hidden_work"?: boolean | null,"kind"?: Database["public"]['Enums']["wbs_node_kind"],"measurement_method"?: Database["public"]['Enums']["measurement_method"] | null,"name"?: string,"op_status"?: Database["public"]['Enums']["service_op_status"] | null,"organization_id"?: string,"parent_id"?: string | null,"path"?: unknown,"percent"?: number | null,"planned_end"?: string | null,"planned_qty"?: number | null,"planned_start"?: string | null,"position"?: number,"priority"?: number | null,"project_id"?: string,"quality_status"?: Database["public"]['Enums']["service_quality_status"] | null,"requires_inspection"?: boolean | null,"responsible_id"?: string | null,"unit"?: string | null,"updated_at"?: string,"visible_to_client"?: boolean,"weight"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "wbs_nodes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wbs_nodes_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "project_indicators"
      referencedColumns: ["organization_id","project_id"]
    },{
      foreignKeyName: "wbs_nodes_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "wbs_nodes_organization_id_project_id_parent_id_fkey"
      columns: ["organization_id","project_id","parent_id"]
isOneToOne: false
      referencedRelation: "wbs_nodes"
      referencedColumns: ["organization_id","project_id","id"]
    },{
      foreignKeyName: "wbs_nodes_organization_id_responsible_id_fkey"
      columns: ["organization_id","responsible_id"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["organization_id","profile_id"]
    }
                  ]
                },"wbs_template_nodes": {
                  Row: {
                    "created_at": string,"created_by": string | null,"default_weight": number,"description": string | null,"id": string,"is_hidden_work": boolean | null,"kind": Database["public"]['Enums']["wbs_node_kind"],"name": string,"organization_id": string,"parent_id": string | null,"position": number,"requires_inspection": boolean | null,"template_id": string,"unit": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"default_weight"?: number,"description"?: string | null,"id"?: string,"is_hidden_work"?: boolean | null,"kind": Database["public"]['Enums']["wbs_node_kind"],"name": string,"organization_id": string,"parent_id"?: string | null,"position"?: number,"requires_inspection"?: boolean | null,"template_id": string,"unit"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"default_weight"?: number,"description"?: string | null,"id"?: string,"is_hidden_work"?: boolean | null,"kind"?: Database["public"]['Enums']["wbs_node_kind"],"name"?: string,"organization_id"?: string,"parent_id"?: string | null,"position"?: number,"requires_inspection"?: boolean | null,"template_id"?: string,"unit"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wbs_template_nodes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wbs_template_nodes_organization_id_template_id_fkey"
      columns: ["organization_id","template_id"]
isOneToOne: false
      referencedRelation: "wbs_templates"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "wbs_template_nodes_organization_id_template_id_parent_id_fkey"
      columns: ["organization_id","template_id","parent_id"]
isOneToOne: false
      referencedRelation: "wbs_template_nodes"
      referencedColumns: ["organization_id","template_id","id"]
    }
                  ]
                },"wbs_templates": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"is_demo": boolean,"name": string,"organization_id": string,"project_type": Database["public"]['Enums']["project_type"] | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_demo"?: boolean,"name": string,"organization_id": string,"project_type"?: Database["public"]['Enums']["project_type"] | null,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_demo"?: boolean,"name"?: string,"organization_id"?: string,"project_type"?: Database["public"]['Enums']["project_type"] | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wbs_templates_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"weight_changes": {
                  Row: {
                    "created_at": string,"created_by": string,"id": string,"organization_id": string,"project_id": string,"reason": string,"updated_at": string,"wbs_node_id": string,"weight_after": number,"weight_before": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"organization_id": string,"project_id": string,"reason": string,"updated_at"?: string,"wbs_node_id": string,"weight_after": number,"weight_before": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"organization_id"?: string,"project_id"?: string,"reason"?: string,"updated_at"?: string,"wbs_node_id"?: string,"weight_after"?: number,"weight_before"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "weight_changes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "weight_changes_organization_id_project_id_wbs_node_id_fkey"
      columns: ["organization_id","project_id","wbs_node_id"]
isOneToOne: false
      referencedRelation: "wbs_nodes"
      referencedColumns: ["organization_id","project_id","id"]
    }
                  ]
                }
          }
          Views: {
            "project_indicators": {
                  Row: {
                    "closure_reminder": boolean | null,"missing_execution_responsibility": boolean | null,"organization_id": string,"permit_expired": boolean | null,"permit_expiring": boolean | null,"project_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "projects_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "accept_invitation":
{ Args: { "p_document_ids": (string)[],"p_full_name"?: string,"p_token": string }; Returns: string
                           },
"add_daily_report_addendum":
{ Args: { "p_id"?: string,"p_report": string,"p_text": string }; Returns: string
                           },
"add_inspection_photo":
{ Args: { "p_attachment": string,"p_inspection": string,"p_item": string }; Returns: undefined
                           },
"add_nonconformity_photo":
{ Args: { "p_attachment": string,"p_nc": string }; Returns: undefined
                           },
"apply_wbs_template":
{ Args: { "p_parent"?: string,"p_project": string,"p_template": string }; Returns: number
                           },
"archive_inspection_template":
{ Args: { "p_template": string }; Returns: undefined
                           },
"can_download_project_pdf":
{ Args: { "p_attachment": string,"p_staff_only"?: boolean }; Returns: boolean
                           },
"change_nonconformity_status":
{ Args: { "p_nc": string,"p_reason"?: string,"p_to": Database["public"]['Enums']["nc_status"] }; Returns: undefined
                           },
"change_quality_status":
{ Args: { "p_node": string,"p_reason"?: string,"p_to": Database["public"]['Enums']["service_quality_status"] }; Returns: undefined
                           },
"change_service_status":
{ Args: { "p_client_op_id"?: string,"p_node": string,"p_reason"?: string,"p_to": Database["public"]['Enums']["service_op_status"] }; Returns: undefined
                           },
"check_c01_pdf_upload":
{ Args: { "p_org": string,"p_project": string }; Returns: undefined
                           },
"check_project_photo_upload":
{ Args: { "p_org": string,"p_project": string }; Returns: undefined
                           },
"claim_data_export":
{ Args: { "p_export": string,"p_lease": string }; Returns: string
                           },
"clear_expired_project_pdf_upload":
{ Args: { "p_id": string }; Returns: undefined
                           },
"clear_expired_project_photo_upload":
{ Args: { "p_id": string }; Returns: undefined
                           },
"close_daily_report":
{ Args: { "p_report": string,"p_revision": number }; Returns: string
                           },
"conclude_inspection":
{ Args: { "p_inspection": string,"p_reason"?: string,"p_result": Database["public"]['Enums']["inspection_status"],"p_severity"?: Database["public"]['Enums']["nc_severity"] }; Returns: string
                           },
"convert_wbs_service_to_group":
{ Args: { "p_node": string }; Returns: undefined
                           },
"create_client_invitation":
{ Args: { "p_client": string,"p_org": string }; Returns: {
              "expires_at": string,"invitation_id": string,"token": string
            }[]
                           },
"create_inspection_template":
{ Args: { "p_category"?: string,"p_name": string,"p_org": string }; Returns: string
                           },
"create_invitation":
{ Args: { "p_can_validate"?: boolean,"p_email": string,"p_org": string,"p_role": Database["public"]['Enums']["member_role"],"p_ttl_hours"?: number }; Returns: {
              "expires_at": string,"invitation_id": string,"token": string
            }[]
                           },
"create_nonconformity":
{ Args: { "p_description"?: string,"p_due_on"?: string,"p_id"?: string,"p_node": string,"p_origin"?: Database["public"]['Enums']["nc_origin"],"p_project": string,"p_responsible"?: string,"p_severity"?: Database["public"]['Enums']["nc_severity"],"p_title": string,"p_visible_to_client"?: boolean }; Returns: string
                           },
"create_organization":
{ Args: { "p_cnpj"?: string,"p_document_ids": (string)[],"p_full_name"?: string,"p_legal_name"?: string,"p_name": string }; Returns: string
                           },
"create_report_link":
{ Args: { "p_days": number,"p_report": string }; Returns: Json
                           },
"data_export_count":
{ Args: { "p_export": string,"p_lease": string,"p_table": string }; Returns: number
                           },
"data_export_files":
{ Args: { "p_after_id"?: string,"p_after_variant"?: string,"p_export": string,"p_lease": string,"p_limit"?: number }; Returns: {
              "attachment_id": string,"mime": string,"object_key": string,"project_id": string,"size_bytes": number,"total": number,"variant": string
            }[]
                           },
"data_export_page":
{ Args: { "p_after"?: Json,"p_export": string,"p_lease": string,"p_limit": number,"p_offset": number,"p_table": string }; Returns: Json
                           },
"data_export_tables":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"data_exports_to_clean":
{ Args: { "p_limit"?: number }; Returns: {
              "id": string,"organization_id": string
            }[]
                           },
"discard_inspection":
{ Args: { "p_inspection": string,"p_reason": string }; Returns: undefined
                           },
"duplicate_wbs_subtree":
{ Args: { "p_node": string }; Returns: string
                           },
"email_claim_batch":
{ Args: { "p_lease": string,"p_limit"?: number }; Returns: {
              "organization_id": string,"outbox_id": string,"project_id": string,"project_name": string,"recipient_email": string
            }[]
                           },
"email_enqueue_updates":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"email_mark_failed":
{ Args: { "p_code": string,"p_lease": string,"p_outbox": string,"p_retry": boolean }; Returns: undefined
                           },
"email_mark_sent":
{ Args: { "p_lease": string,"p_outbox": string }; Returns: undefined
                           },
"email_start_send":
{ Args: { "p_lease": string,"p_outbox": string }; Returns: boolean
                           },
"expired_project_pdf_uploads":
{ Args: Record<PropertyKey, never>; Returns: {
              "has_attachment": boolean,"id": string,"object_key": string
            }[]
                           },
"expired_project_photo_uploads":
{ Args: Record<PropertyKey, never>; Returns: {
              "has_attachment": boolean,"id": string,"object_prefix": string
            }[]
                           },
"fail_data_export":
{ Args: { "p_export": string,"p_lease": string,"p_message": string }; Returns: undefined
                           },
"finalize_rdo_pdf":
{ Args: { "p_actor": string,"p_export": string,"p_lease": string,"p_org": string,"p_project": string,"p_sha256": string,"p_size": number }; Returns: string
                           },
"finalize_report_pdf":
{ Args: { "p_actor": string,"p_lease": string,"p_org": string,"p_project": string,"p_report": string,"p_sha256": string,"p_size": number }; Returns: string
                           },
"finish_data_export":
{ Args: { "p_export": string,"p_lease": string }; Returns: string
                           },
"get_invitation":
{ Args: { "p_token": string }; Returns: {
              "email_hint": string,"organization_name": string,"role": Database["public"]['Enums']["member_role"],"status": string
            }[]
                           },
"get_project_progress":
{ Args: { "p_org": string,"p_project": string }; Returns: {
              "node_id": string,"physical": number,"validated": number,"weights_defaulted": boolean
            }[]
                           },
"get_published_progress":
{ Args: { "p_org": string,"p_project": string }; Returns: Json
                           },
"get_report_pdf":
{ Args: { "p_actor": string,"p_report": string }; Returns: string
                           },
"list_c01_client_contacts":
{ Args: { "p_archived"?: boolean,"p_org": string,"p_project"?: string }; Returns: {
              "email": string,"id": string,"name": string,"phone": string
            }[]
                           },
"list_project_acknowledgments":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_org": string,"p_project": string }; Returns: {
              "acknowledged_at": string,"acknowledgment_id": string,"content_hash": string,"published_at": string,"record_hash": string,"signer_id": string,"signer_name": string,"target_id": string,"target_type": string,"title": string
            }[]
                           },
"list_project_audit":
{ Args: { "p_before"?: string,"p_before_id"?: number,"p_limit"?: number,"p_org": string,"p_project": string }; Returns: {
              "action": string,"actor_name": string,"at": string,"changed_fields": (string)[],"id": number,"new_values": Json,"old_values": Json,"row_id": string,"table_name": string
            }[]
                           },
"list_published_project_documents":
{ Args: { "p_org": string,"p_project": string }; Returns: {
              "attachment_id": string,"category": Database["public"]['Enums']["document_category"],"document_id": string,"published_at": string,"title": string,"version": number,"version_id": string
            }[]
                           },
"list_service_photos":
{ Args: { "p_node": string }; Returns: {
              "author_id": string,"captured_at": string,"description": string,"has_original": boolean,"height": number,"id": string,"is_hidden_work": boolean,"location_text": string,"uploaded_at": string,"visible_to_client": boolean,"width": number
            }[]
                           },
"mark_data_export_cleaned":
{ Args: { "p_export": string }; Returns: undefined
                           },
"photo_object_key":
{ Args: { "p_attachment": string,"p_variant": string }; Returns: string
                           },
"platform_archive_announcement":
{ Args: { "p_id": string }; Returns: undefined
                           },
"platform_create_announcement":
{ Args: { "p_body": string,"p_ends_at"?: string,"p_level"?: string,"p_title": string }; Returns: string
                           },
"platform_is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"platform_organizations":
{ Args: Record<PropertyKey, never>; Returns: {
              "admins": number,"clients": number,"collaborators": number,"created_at": string,"engineers": number,"id": string,"invitations_open": number,"last_activity_at": string,"last_sign_in_at": string,"members_suspended": number,"name": string,"suspended_at": string,"suspended_reason": string
            }[]
                           },
"platform_overview":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"platform_publish_legal_document":
{ Args: { "p_content": string,"p_is_draft"?: boolean,"p_kind": Database["public"]['Enums']["legal_document_kind"],"p_version": string }; Returns: string
                           },
"platform_set_suspension":
{ Args: { "p_org": string,"p_reason"?: string,"p_suspend": boolean }; Returns: undefined
                           },
"portal_acknowledge":
{ Args: { "p_content_hash": string,"p_content_version": string,"p_project": string,"p_target": string,"p_target_type": string }; Returns: string
                           },
"portal_get_project":
{ Args: { "p_project": string }; Returns: {
              "actual_end": string,"actual_start": string,"address_summary": string,"client_name": string,"cover_photo_id": string,"description": string,"handover_on": string,"organization_brand_color": string,"organization_id": string,"organization_logo_path": string,"organization_name": string,"planned_end": string,"planned_start": string,"project_id": string,"project_name": string,"published_snapshot": Json,"status": Database["public"]['Enums']["project_status"],"technical_responsible": string,"warranty_until": string
            }[]
                           },
"portal_list_project_documents":
{ Args: { "p_project": string }; Returns: {
              "attachment_id": string,"category": Database["public"]['Enums']["document_category"],"document_id": string,"published_at": string,"title": string,"version": number,"version_id": string
            }[]
                           },
"portal_list_project_photos":
{ Args: { "p_group_id"?: string,"p_hidden_only"?: boolean,"p_limit"?: number,"p_node_id"?: string,"p_offset"?: number,"p_project": string }; Returns: {
              "attachment_id": string,"captured_at": string,"description": string,"group_id": string,"group_name": string,"height": number,"hidden_count": number,"is_hidden_work": boolean,"location_text": string,"service_name": string,"total_count": number,"uploaded_at": string,"wbs_node_id": string,"width": number
            }[]
                           },
"portal_list_project_updates":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_project": string,"p_type"?: Database["public"]['Enums']["project_update_type"] }; Returns: {
              "author_name": string,"body": string,"id": string,"published_at": string,"title": string,"total_count": number,"type": Database["public"]['Enums']["project_update_type"],"wbs_node_id": string,"wbs_node_name": string
            }[]
                           },
"portal_list_projects":
{ Args: Record<PropertyKey, never>; Returns: {
              "actual_start": string,"address_summary": string,"client_name": string,"cover_photo_id": string,"handover_on": string,"last_update_published_at": string,"last_update_title": string,"organization_brand_color": string,"organization_id": string,"organization_logo_path": string,"organization_name": string,"planned_end": string,"planned_start": string,"project_id": string,"project_name": string,"published_at": string,"published_physical": number,"published_validated": number,"status": Database["public"]['Enums']["project_status"],"warranty_until": string
            }[]
                           },
"portal_list_reports":
{ Args: { "p_project": string }; Returns: {
              "acknowledged_at": string,"can_acknowledge": boolean,"content_hash": string,"content_version": string,"generated_at": string,"id": string,"kind": string,"period_end": string,"period_start": string
            }[]
                           },
"portal_update_ack_state":
{ Args: { "p_body": string,"p_project": string,"p_published_at": string,"p_title": string,"p_type": string,"p_update": string }; Returns: {
              "acknowledged_at": string,"can_acknowledge": boolean,"content_hash": string,"content_version": string
            }[]
                           },
"prepare_rdo_pdf":
{ Args: { "p_actor": string,"p_from": string,"p_org": string,"p_project": string,"p_to": string }; Returns: Json
                           },
"prepare_report_pdf":
{ Args: { "p_actor": string,"p_from": string,"p_kind": string,"p_org": string,"p_project": string,"p_publish": boolean,"p_report": string,"p_to": string }; Returns: Json
                           },
"project_pdf_request_version":
{ Args: { "p_actor": string,"p_hash": string,"p_org": string,"p_project": string,"p_request": string }; Returns: string
                           },
"publish_inspection_template":
{ Args: { "p_template": string }; Returns: number
                           },
"publish_progress_snapshot":
{ Args: { "p_snapshot": string }; Returns: undefined
                           },
"record_data_export_links":
{ Args: { "p_actor": string,"p_export": string }; Returns: string
                           },
"record_data_export_part":
{ Args: { "p_export": string,"p_lease": string,"p_part": Json }; Returns: undefined
                           },
"record_project_pdf":
{ Args: { "p_actor": string,"p_attachment": string,"p_category": Database["public"]['Enums']["document_category"],"p_document": string,"p_hash": string,"p_notes": string,"p_org": string,"p_project": string,"p_require_internal"?: boolean,"p_size": number,"p_title": string,"p_visible": boolean }; Returns: string
                           },
"record_project_pdf_request":
{ Args: { "p_actor": string,"p_attachment": string,"p_category": Database["public"]['Enums']["document_category"],"p_document": string,"p_hash": string,"p_notes": string,"p_org": string,"p_project": string,"p_request": string,"p_require_internal"?: boolean,"p_size": number,"p_title": string,"p_visible": boolean }; Returns: string
                           },
"record_project_photo":
{ Args: { "p_accuracy": number,"p_actor": string,"p_attachment": string,"p_captured_at": string,"p_description": string,"p_has_original": boolean,"p_height": number,"p_hidden_work": boolean,"p_latitude": number,"p_location_text": string,"p_longitude": number,"p_mime": string,"p_node": string,"p_org": string,"p_original_size": number,"p_project": string,"p_sha256_original": string,"p_sha256_stored": string,"p_size": number,"p_thumb_size": number,"p_visible": boolean,"p_width": number }; Returns: string
                           },
"release_data_export":
{ Args: { "p_export": string,"p_lease": string }; Returns: undefined
                           },
"release_project_photo":
{ Args: { "p_actor": string,"p_attachment": string,"p_lease": string }; Returns: undefined
                           },
"release_rdo_pdf":
{ Args: { "p_actor": string,"p_export": string,"p_lease": string,"p_org": string,"p_project": string }; Returns: boolean
                           },
"release_report_pdf":
{ Args: { "p_actor": string,"p_lease": string,"p_org": string,"p_project": string,"p_report": string }; Returns: boolean
                           },
"remove_inspection_photo":
{ Args: { "p_attachment": string,"p_inspection": string,"p_item": string }; Returns: undefined
                           },
"renew_data_export":
{ Args: { "p_export": string,"p_lease": string }; Returns: undefined
                           },
"request_data_export":
{ Args: { "p_org": string }; Returns: string
                           },
"reserve_project_pdf":
{ Args: { "p_actor": string,"p_org": string,"p_project": string }; Returns: string
                           },
"reserve_project_photo":
{ Args: { "p_actor": string,"p_attachment": string,"p_lease"?: string,"p_org": string,"p_project": string }; Returns: string
                           },
"resolve_report_link":
{ Args: { "p_token": string }; Returns: Json
                           },
"restore_c01_project":
{ Args: { "p_org": string,"p_project": string }; Returns: undefined
                           },
"revoke_client_access":
{ Args: { "p_client": string,"p_org": string }; Returns: undefined
                           },
"revoke_invitation":
{ Args: { "p_invitation_id": string }; Returns: undefined
                           },
"revoke_report_link":
{ Args: { "p_link": string }; Returns: boolean
                           },
"save_client":
{ Args: { "p_document"?: string,"p_email"?: string,"p_name": string,"p_new_client": string,"p_notes"?: string,"p_org": string,"p_phone"?: string,"p_type": Database["public"]['Enums']["person_type"] }; Returns: string
                           } |
{ Args: { "p_client"?: string,"p_document"?: string,"p_email"?: string,"p_name": string,"p_notes"?: string,"p_org": string,"p_phone"?: string,"p_type": Database["public"]['Enums']["person_type"] }; Returns: string
                           },
"save_daily_report_draft":
{ Args: { "p_afternoon"?: Database["public"]['Enums']["daily_report_weather"],"p_afternoon_note"?: string,"p_date": string,"p_equipment"?: Json,"p_materials_note"?: string,"p_morning"?: Database["public"]['Enums']["daily_report_weather"],"p_morning_note"?: string,"p_next_day_plan"?: string,"p_no_activity"?: boolean,"p_occurrences_note"?: string,"p_operation"?: string,"p_org": string,"p_pending_note"?: string,"p_photos"?: Json,"p_project": string,"p_report": string,"p_revision": number,"p_services"?: Json,"p_visits_note"?: string,"p_workable_afternoon"?: boolean,"p_workable_morning"?: boolean,"p_workforce"?: Json }; Returns: number
                           },
"save_inspection_answers":
{ Args: { "p_answers": Json,"p_inspection": string,"p_notes"?: string }; Returns: undefined
                           },
"save_inspection_template_draft":
{ Args: { "p_base"?: string,"p_items": Json,"p_template": string }; Returns: string
                           },
"save_wbs_as_template":
{ Args: { "p_description"?: string,"p_name": string,"p_project": string }; Returns: string
                           },
"set_client_document":
{ Args: { "p_client": string,"p_document": string,"p_org": string }; Returns: undefined
                           },
"set_photo_visibility":
{ Args: { "p_attachment": string,"p_visible": boolean }; Returns: undefined
                           },
"set_planned_quantity":
{ Args: { "p_node": string,"p_planned": number,"p_reason": string }; Returns: undefined
                           },
"set_project_document_publication":
{ Args: { "p_document": string,"p_version"?: string }; Returns: undefined
                           },
"set_requires_inspection":
{ Args: { "p_node": string,"p_reason": string,"p_required": boolean }; Returns: undefined
                           },
"set_wbs_weight":
{ Args: { "p_node": string,"p_reason": string,"p_weight": number }; Returns: undefined
                           },
"start_inspection":
{ Args: { "p_node": string,"p_template": string }; Returns: string
                           },
"take_progress_snapshot":
{ Args: { "p_kind"?: Database["public"]['Enums']["progress_snapshot_kind"],"p_project": string }; Returns: string
                           },
"update_nonconformity":
{ Args: { "p_corrective_action": string,"p_description": string,"p_due_on": string,"p_nc": string,"p_probable_cause": string,"p_responsible": string,"p_severity": Database["public"]['Enums']["nc_severity"],"p_title": string,"p_visible_to_client": boolean }; Returns: undefined
                           },
"update_service_progress":
{ Args: { "p_client_created_at"?: string,"p_client_entry_id"?: string,"p_executed_qty"?: number,"p_justification"?: string,"p_node": string,"p_percent"?: number,"p_source"?: Database["public"]['Enums']["progress_source"] }; Returns: string
                           },
"withdraw_report":
{ Args: { "p_report": string }; Returns: boolean
                           }
          }
          Enums: {
            "attachment_kind": "document"|"photo","attachment_upload_status": "pending"|"complete"|"failed","contract_mode": "administration"|"lump_sum"|"unit_price"|"labor_only"|"consulting","daily_report_status": "draft"|"closed","daily_report_weather": "sun"|"cloud"|"rain"|"storm","daily_report_workforce_kind": "own"|"third","data_export_status": "requested"|"running"|"ready"|"expired"|"failed","document_category": "design"|"technical_responsibility"|"legal"|"contract"|"memorial"|"report_test"|"safety"|"manual"|"other","inspection_answer": "conforming"|"non_conforming"|"not_applicable","inspection_status": "draft"|"approved"|"rejected"|"discarded","legal_document_kind": "terms"|"privacy"|"dpa","measurement_method": "percent"|"quantity"|"milestones","member_role": "admin"|"engineer"|"collaborator"|"client","member_status": "active"|"suspended"|"revoked","nc_origin": "fvs"|"inspection_visit"|"client"|"other","nc_severity": "low"|"medium"|"high"|"critical","nc_status": "open"|"analysis"|"correcting"|"awaiting_reinspection"|"resolved"|"closed"|"cancelled","person_type": "PF"|"PJ","professional_council": "CREA"|"CAU"|"CFT"|"CRT","progress_snapshot_kind": "weekly"|"manual"|"report","progress_source": "field"|"admin"|"sync","project_status": "planning"|"awaiting_start"|"in_progress"|"suspended"|"completed"|"in_warranty"|"archived"|"cancelled","project_type": "residential_new"|"renovation"|"extension"|"commercial"|"condominium"|"other","project_update_type": "milestone"|"progress"|"photos"|"validation"|"issue"|"document"|"schedule"|"report"|"delivery","service_op_status": "not_started"|"in_progress"|"finished"|"suspended"|"cancelled"|"not_applicable","service_quality_status": "not_applicable"|"awaiting_inspection"|"approved"|"rejected"|"in_correction"|"awaiting_reinspection","technical_activity": "design_architecture"|"design_structure"|"design_installations"|"execution"|"supervision"|"technical_direction"|"report"|"consulting","technical_responsibility_status": "active"|"closed"|"replaced"|"cancelled","technical_responsibility_type": "ART"|"RRT"|"TRT","wbs_node_kind": "group"|"service"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "attachment_kind": ["document", "photo"],"attachment_upload_status": ["pending", "complete", "failed"],"contract_mode": ["administration", "lump_sum", "unit_price", "labor_only", "consulting"],"daily_report_status": ["draft", "closed"],"daily_report_weather": ["sun", "cloud", "rain", "storm"],"daily_report_workforce_kind": ["own", "third"],"data_export_status": ["requested", "running", "ready", "expired", "failed"],"document_category": ["design", "technical_responsibility", "legal", "contract", "memorial", "report_test", "safety", "manual", "other"],"inspection_answer": ["conforming", "non_conforming", "not_applicable"],"inspection_status": ["draft", "approved", "rejected", "discarded"],"legal_document_kind": ["terms", "privacy", "dpa"],"measurement_method": ["percent", "quantity", "milestones"],"member_role": ["admin", "engineer", "collaborator", "client"],"member_status": ["active", "suspended", "revoked"],"nc_origin": ["fvs", "inspection_visit", "client", "other"],"nc_severity": ["low", "medium", "high", "critical"],"nc_status": ["open", "analysis", "correcting", "awaiting_reinspection", "resolved", "closed", "cancelled"],"person_type": ["PF", "PJ"],"professional_council": ["CREA", "CAU", "CFT", "CRT"],"progress_snapshot_kind": ["weekly", "manual", "report"],"progress_source": ["field", "admin", "sync"],"project_status": ["planning", "awaiting_start", "in_progress", "suspended", "completed", "in_warranty", "archived", "cancelled"],"project_type": ["residential_new", "renovation", "extension", "commercial", "condominium", "other"],"project_update_type": ["milestone", "progress", "photos", "validation", "issue", "document", "schedule", "report", "delivery"],"service_op_status": ["not_started", "in_progress", "finished", "suspended", "cancelled", "not_applicable"],"service_quality_status": ["not_applicable", "awaiting_inspection", "approved", "rejected", "in_correction", "awaiting_reinspection"],"technical_activity": ["design_architecture", "design_structure", "design_installations", "execution", "supervision", "technical_direction", "report", "consulting"],"technical_responsibility_status": ["active", "closed", "replaced", "cancelled"],"technical_responsibility_type": ["ART", "RRT", "TRT"],"wbs_node_kind": ["group", "service"]
          }
        }
} as const

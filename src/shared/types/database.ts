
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
            "attachments": {
                  Row: {
                    "author_id": string,"created_at": string,"created_by": string,"id": string,"kind": Database["public"]['Enums']["attachment_kind"],"mime": string,"organization_id": string,"project_id": string,"sha256_original": string,"sha256_stored": string,"size_bytes": number,"storage_key": string | null,"updated_at": string,"upload_status": Database["public"]['Enums']["attachment_upload_status"],"uploaded_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["attachment_kind"],"mime"?: string,"organization_id": string,"project_id": string,"sha256_original": string,"sha256_stored": string,"size_bytes": number,"storage_key"?: never,"updated_at"?: string,"upload_status"?: Database["public"]['Enums']["attachment_upload_status"],"uploaded_at"?: string | null
                  }
                  Update: {
                    "author_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["attachment_kind"],"mime"?: string,"organization_id"?: string,"project_id"?: string,"sha256_original"?: string,"sha256_stored"?: string,"size_bytes"?: number,"storage_key"?: never,"updated_at"?: string,"upload_status"?: Database["public"]['Enums']["attachment_upload_status"],"uploaded_at"?: string | null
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
                    "client_id": string | null,"created_at": string,"created_by": string,"email": string,"expires_at": string,"id": string,"organization_id": string,"revoked_at": string | null,"role": Database["public"]['Enums']["member_role"],"token_hash": string,"updated_at": string,"used_at": string | null,"used_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id"?: string | null,"created_at"?: string,"created_by"?: string,"email": string,"expires_at": string,"id"?: string,"organization_id": string,"revoked_at"?: string | null,"role": Database["public"]['Enums']["member_role"],"token_hash": string,"updated_at"?: string,"used_at"?: string | null,"used_by"?: string | null
                  }
                  Update: {
                    "client_id"?: string | null,"created_at"?: string,"created_by"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"organization_id"?: string,"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["member_role"],"token_hash"?: string,"updated_at"?: string,"used_at"?: string | null,"used_by"?: string | null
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
{ Args: { "p_document_ids": (string)[],"p_token": string }; Returns: string
                           },
"can_download_project_pdf":
{ Args: { "p_attachment": string,"p_staff_only"?: boolean }; Returns: boolean
                           },
"check_c01_pdf_upload":
{ Args: { "p_org": string,"p_project": string }; Returns: undefined
                           },
"clear_expired_project_pdf_upload":
{ Args: { "p_id": string }; Returns: undefined
                           },
"create_client_invitation":
{ Args: { "p_client": string,"p_org": string }; Returns: {
              "expires_at": string,"invitation_id": string,"token": string
            }[]
                           },
"create_invitation":
{ Args: { "p_email": string,"p_org": string,"p_role": Database["public"]['Enums']["member_role"],"p_ttl_hours"?: number }; Returns: {
              "expires_at": string,"invitation_id": string,"token": string
            }[]
                           },
"create_organization":
{ Args: { "p_cnpj"?: string,"p_document_ids": (string)[],"p_full_name"?: string,"p_legal_name"?: string,"p_name": string }; Returns: string
                           },
"expired_project_pdf_uploads":
{ Args: Record<PropertyKey, never>; Returns: {
              "has_attachment": boolean,"id": string,"object_key": string
            }[]
                           },
"get_invitation":
{ Args: { "p_token": string }; Returns: {
              "email_hint": string,"organization_name": string,"role": Database["public"]['Enums']["member_role"],"status": string
            }[]
                           },
"list_c01_client_contacts":
{ Args: { "p_archived"?: boolean,"p_org": string,"p_project"?: string }; Returns: {
              "email": string,"id": string,"name": string,"phone": string
            }[]
                           },
"list_published_project_documents":
{ Args: { "p_org": string,"p_project": string }; Returns: {
              "attachment_id": string,"category": Database["public"]['Enums']["document_category"],"document_id": string,"published_at": string,"title": string,"version": number,"version_id": string
            }[]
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
"record_project_pdf":
{ Args: { "p_actor": string,"p_attachment": string,"p_category": Database["public"]['Enums']["document_category"],"p_document": string,"p_hash": string,"p_notes": string,"p_org": string,"p_project": string,"p_require_internal"?: boolean,"p_size": number,"p_title": string,"p_visible": boolean }; Returns: string
                           },
"reserve_project_pdf":
{ Args: { "p_actor": string,"p_org": string,"p_project": string }; Returns: string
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
"save_client":
{ Args: { "p_client"?: string,"p_document"?: string,"p_email"?: string,"p_name": string,"p_notes"?: string,"p_org": string,"p_phone"?: string,"p_type": Database["public"]['Enums']["person_type"] }; Returns: string
                           },
"set_client_document":
{ Args: { "p_client": string,"p_document": string,"p_org": string }; Returns: undefined
                           },
"set_project_document_publication":
{ Args: { "p_document": string,"p_version"?: string }; Returns: undefined
                           }
          }
          Enums: {
            "attachment_kind": "document","attachment_upload_status": "pending"|"complete"|"failed","contract_mode": "administration"|"lump_sum"|"unit_price"|"labor_only"|"consulting","document_category": "design"|"technical_responsibility"|"legal"|"contract"|"memorial"|"report_test"|"safety"|"manual"|"other","legal_document_kind": "terms"|"privacy"|"dpa","member_role": "admin"|"engineer"|"collaborator"|"client","member_status": "active"|"suspended"|"revoked","person_type": "PF"|"PJ","professional_council": "CREA"|"CAU"|"CFT"|"CRT","project_status": "planning"|"awaiting_start"|"in_progress"|"suspended"|"completed"|"in_warranty"|"archived"|"cancelled","project_type": "residential_new"|"renovation"|"extension"|"commercial"|"condominium"|"other","technical_activity": "design_architecture"|"design_structure"|"design_installations"|"execution"|"supervision"|"technical_direction"|"report"|"consulting","technical_responsibility_status": "active"|"closed"|"replaced"|"cancelled","technical_responsibility_type": "ART"|"RRT"|"TRT"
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
            "attachment_kind": ["document"],"attachment_upload_status": ["pending", "complete", "failed"],"contract_mode": ["administration", "lump_sum", "unit_price", "labor_only", "consulting"],"document_category": ["design", "technical_responsibility", "legal", "contract", "memorial", "report_test", "safety", "manual", "other"],"legal_document_kind": ["terms", "privacy", "dpa"],"member_role": ["admin", "engineer", "collaborator", "client"],"member_status": ["active", "suspended", "revoked"],"person_type": ["PF", "PJ"],"professional_council": ["CREA", "CAU", "CFT", "CRT"],"project_status": ["planning", "awaiting_start", "in_progress", "suspended", "completed", "in_warranty", "archived", "cancelled"],"project_type": ["residential_new", "renovation", "extension", "commercial", "condominium", "other"],"technical_activity": ["design_architecture", "design_structure", "design_installations", "execution", "supervision", "technical_direction", "report", "consulting"],"technical_responsibility_status": ["active", "closed", "replaced", "cancelled"],"technical_responsibility_type": ["ART", "RRT", "TRT"]
          }
        }
} as const

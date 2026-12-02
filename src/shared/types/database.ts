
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
            "audit_logs": {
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
            [_ in never]: never
          }
          Functions: {
            "accept_invitation":
{ Args: { "p_document_ids": (string)[],"p_token": string }; Returns: string
                           },
"create_invitation":
{ Args: { "p_email": string,"p_org": string,"p_role": Database["public"]['Enums']["member_role"],"p_ttl_hours"?: number }; Returns: {
              "expires_at": string,"invitation_id": string,"token": string
            }[]
                           },
"create_organization":
{ Args: { "p_cnpj"?: string,"p_document_ids": (string)[],"p_full_name"?: string,"p_legal_name"?: string,"p_name": string }; Returns: string
                           },
"get_invitation":
{ Args: { "p_token": string }; Returns: {
              "email_hint": string,"organization_name": string,"role": Database["public"]['Enums']["member_role"],"status": string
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
"revoke_invitation":
{ Args: { "p_invitation_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "legal_document_kind": "terms"|"privacy"|"dpa","member_role": "admin"|"engineer"|"collaborator"|"client","member_status": "active"|"suspended"|"revoked","professional_council": "CREA"|"CAU"|"CFT"|"CRT"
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
            "legal_document_kind": ["terms", "privacy", "dpa"],"member_role": ["admin", "engineer", "collaborator", "client"],"member_status": ["active", "suspended", "revoked"],"professional_council": ["CREA", "CAU", "CFT", "CRT"]
          }
        }
} as const

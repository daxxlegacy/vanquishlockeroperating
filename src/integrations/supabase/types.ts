export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admin_site_access: {
        Row: {
          created_at: string
          granted_by: string | null
          site_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          granted_by?: string | null
          site_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          site_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_site_access_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_site_access_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_run_items: {
        Row: {
          badge_number: string | null
          created_at: string
          employee_name: string | null
          id: string
          location: string | null
          locker_id: string | null
          locker_number: string | null
          prior_status: string | null
          row_label: string | null
          run_id: string
          site_id: string
          succeeded: boolean
          termination_id: string | null
        }
        ComputedFields: never
        Insert: {
          badge_number?: string | null
          created_at?: string
          employee_name?: string | null
          id?: string
          location?: string | null
          locker_id?: string | null
          locker_number?: string | null
          prior_status?: string | null
          row_label?: string | null
          run_id: string
          site_id?: string
          succeeded?: boolean
          termination_id?: string | null
        }
        Update: {
          badge_number?: string | null
          created_at?: string
          employee_name?: string | null
          id?: string
          location?: string | null
          locker_id?: string | null
          locker_number?: string | null
          prior_status?: string | null
          row_label?: string | null
          run_id?: string
          site_id?: string
          succeeded?: boolean
          termination_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "automation_run_items_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "automation_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_run_items_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_runs: {
        Row: {
          candidates_count: number
          created_at: string
          dry_run: boolean
          executed_by: string
          executed_by_email: string | null
          failed_count: number
          filename: string | null
          id: string
          reason: string | null
          site_id: string
          task_type: string
          terminated_count: number
          termination_date: string | null
          undone_at: string | null
          undone_by: string | null
        }
        ComputedFields: never
        Insert: {
          candidates_count?: number
          created_at?: string
          dry_run?: boolean
          executed_by: string
          executed_by_email?: string | null
          failed_count?: number
          filename?: string | null
          id?: string
          reason?: string | null
          site_id?: string
          task_type?: string
          terminated_count?: number
          termination_date?: string | null
          undone_at?: string | null
          undone_by?: string | null
        }
        Update: {
          candidates_count?: number
          created_at?: string
          dry_run?: boolean
          executed_by?: string
          executed_by_email?: string | null
          failed_count?: number
          filename?: string | null
          id?: string
          reason?: string | null
          site_id?: string
          task_type?: string
          terminated_count?: number
          termination_date?: string | null
          undone_at?: string | null
          undone_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "automation_runs_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      deletion_audit: {
        Row: {
          affected_count: number
          affected_locker_numbers: string[] | null
          created_at: string
          deleted_by: string
          deleted_by_email: string | null
          deletion_kind: string
          details: Json | null
          id: string
          location: string
          locker_id: string | null
          locker_number: string | null
          reason: string
          site_id: string
          undone_at: string | null
          undone_by: string | null
        }
        ComputedFields: never
        Insert: {
          affected_count?: number
          affected_locker_numbers?: string[] | null
          created_at?: string
          deleted_by: string
          deleted_by_email?: string | null
          deletion_kind: string
          details?: Json | null
          id?: string
          location: string
          locker_id?: string | null
          locker_number?: string | null
          reason: string
          site_id?: string
          undone_at?: string | null
          undone_by?: string | null
        }
        Update: {
          affected_count?: number
          affected_locker_numbers?: string[] | null
          created_at?: string
          deleted_by?: string
          deleted_by_email?: string | null
          deletion_kind?: string
          details?: Json | null
          id?: string
          location?: string
          locker_id?: string | null
          locker_number?: string | null
          reason?: string
          site_id?: string
          undone_at?: string | null
          undone_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deletion_audit_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      duplicate_resolution_requests: {
        Row: {
          badge_number: string
          claim_id: string | null
          created_at: string
          employee_name: string | null
          generated_by: string
          generated_by_email: string | null
          id: string
          locker_numbers: string[]
          resolved_at: string | null
          site_id: string
          target_url: string | null
        }
        ComputedFields: never
        Insert: {
          badge_number: string
          claim_id?: string | null
          created_at?: string
          employee_name?: string | null
          generated_by: string
          generated_by_email?: string | null
          id?: string
          locker_numbers?: string[]
          resolved_at?: string | null
          site_id?: string
          target_url?: string | null
        }
        Update: {
          badge_number?: string
          claim_id?: string | null
          created_at?: string
          employee_name?: string | null
          generated_by?: string
          generated_by_email?: string | null
          id?: string
          locker_numbers?: string[]
          resolved_at?: string | null
          site_id?: string
          target_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "duplicate_resolution_requests_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      faq_assistant_log: {
        Row: {
          answer: string | null
          asked_at: string
          id: string
          ip_address: unknown
          question: string
          site_id: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          asked_at?: string
          id?: string
          ip_address?: unknown
          question: string
          site_id?: string
        }
        Update: {
          answer?: string | null
          asked_at?: string
          id?: string
          ip_address?: unknown
          question?: string
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "faq_assistant_log_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      locker_change_log: {
        Row: {
          action: string
          changed_at: string
          changed_by: string | null
          changed_by_email: string | null
          field: string
          id: string
          locker_id: string | null
          locker_number: string
          new_value: string | null
          old_value: string | null
          site_id: string
          source: string
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_at?: string
          changed_by?: string | null
          changed_by_email?: string | null
          field: string
          id?: string
          locker_id?: string | null
          locker_number: string
          new_value?: string | null
          old_value?: string | null
          site_id?: string
          source?: string
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string | null
          changed_by_email?: string | null
          field?: string
          id?: string
          locker_id?: string | null
          locker_number?: string
          new_value?: string | null
          old_value?: string | null
          site_id?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "locker_change_log_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      locker_identity_claims: {
        Row: {
          admin_notes: string | null
          badge_number: string
          claim_type: Database["public"]["Enums"]["locker_claim_type"]
          client_ip: unknown
          contact_number: string
          created_at: string
          full_name: string
          id: string
          location: string | null
          locker_number: string
          other_locker_numbers: string[] | null
          reviewed_at: string | null
          reviewed_by: string | null
          site_id: string
          source: string | null
          status: Database["public"]["Enums"]["locker_claim_status"]
          still_using: boolean | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          badge_number: string
          claim_type: Database["public"]["Enums"]["locker_claim_type"]
          client_ip?: unknown
          contact_number: string
          created_at?: string
          full_name: string
          id?: string
          location?: string | null
          locker_number: string
          other_locker_numbers?: string[] | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          site_id?: string
          source?: string | null
          status?: Database["public"]["Enums"]["locker_claim_status"]
          still_using?: boolean | null
          updated_at?: string
        }
        Update: {
          admin_notes?: string | null
          badge_number?: string
          claim_type?: Database["public"]["Enums"]["locker_claim_type"]
          client_ip?: unknown
          contact_number?: string
          created_at?: string
          full_name?: string
          id?: string
          location?: string | null
          locker_number?: string
          other_locker_numbers?: string[] | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          site_id?: string
          source?: string | null
          status?: Database["public"]["Enums"]["locker_claim_status"]
          still_using?: boolean | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "locker_identity_claims_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      locker_location_relocation_audit: {
        Row: {
          batch_id: string
          changed_at: string
          changed_by: string
          changed_by_email: string
          id: string
          locker_id: string
          locker_number: string
          new_location: string
          old_location: string
          site_id: string
        }
        ComputedFields: never
        Insert: {
          batch_id: string
          changed_at?: string
          changed_by: string
          changed_by_email: string
          id?: string
          locker_id: string
          locker_number: string
          new_location: string
          old_location: string
          site_id?: string
        }
        Update: {
          batch_id?: string
          changed_at?: string
          changed_by?: string
          changed_by_email?: string
          id?: string
          locker_id?: string
          locker_number?: string
          new_location?: string
          old_location?: string
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "locker_location_relocation_audit_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relocation_batch_fk"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "locker_location_relocation_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      locker_location_relocation_batches: {
        Row: {
          created_at: string
          description: string
          id: string
          locker_count: number
          performed_by: string
          performed_by_email: string
          site_id: string
          verification: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          id: string
          locker_count: number
          performed_by: string
          performed_by_email: string
          site_id?: string
          verification?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          locker_count?: number
          performed_by?: string
          performed_by_email?: string
          site_id?: string
          verification?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "locker_location_relocation_batches_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      locker_lookup_attempts: {
        Row: {
          attempted_at: string
          entered_badge: string | null
          failure_reason: string | null
          id: string
          ip_address: string | null
          locker_number: string | null
          owner_badge_snapshot: string | null
          owner_name_snapshot: string | null
          site_id: string
          success: boolean
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          entered_badge?: string | null
          failure_reason?: string | null
          id?: string
          ip_address?: string | null
          locker_number?: string | null
          owner_badge_snapshot?: string | null
          owner_name_snapshot?: string | null
          site_id?: string
          success?: boolean
        }
        Update: {
          attempted_at?: string
          entered_badge?: string | null
          failure_reason?: string | null
          id?: string
          ip_address?: string | null
          locker_number?: string | null
          owner_badge_snapshot?: string | null
          owner_name_snapshot?: string | null
          site_id?: string
          success?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "locker_lookup_attempts_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      locker_number_rename_audit: {
        Row: {
          created_at: string
          description: string
          id: string
          locker_count: number
          mapping: NonNullable<Json>
          performed_by: string
          performed_by_email: string
          site_id: string
          verification: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          id?: string
          locker_count: number
          mapping: NonNullable<Json>
          performed_by: string
          performed_by_email: string
          site_id?: string
          verification?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          locker_count?: number
          mapping?: NonNullable<Json>
          performed_by?: string
          performed_by_email?: string
          site_id?: string
          verification?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "locker_number_rename_audit_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      locker_occupancy: {
        Row: {
          badge_number: string | null
          batch_intake_date: string | null
          category: string
          contact: string | null
          created_at: string
          department: string | null
          employee_name: string | null
          gradeset: string | null
          id: string
          key_lock_type: string | null
          locker_location_by_row: string | null
          locker_number: string
          locker_row: string | null
          locker_unit: string | null
          national_id: string | null
          reason_category: string | null
          reason_code: string | null
          remarks: string | null
          site_id: string
          source_filename: string | null
          status: string | null
          termination_date: string | null
          termination_type: string | null
          updated_at: string
          work_location: string | null
        }
        ComputedFields: never
        Insert: {
          badge_number?: string | null
          batch_intake_date?: string | null
          category: string
          contact?: string | null
          created_at?: string
          department?: string | null
          employee_name?: string | null
          gradeset?: string | null
          id?: string
          key_lock_type?: string | null
          locker_location_by_row?: string | null
          locker_number: string
          locker_row?: string | null
          locker_unit?: string | null
          national_id?: string | null
          reason_category?: string | null
          reason_code?: string | null
          remarks?: string | null
          site_id?: string
          source_filename?: string | null
          status?: string | null
          termination_date?: string | null
          termination_type?: string | null
          updated_at?: string
          work_location?: string | null
        }
        Update: {
          badge_number?: string | null
          batch_intake_date?: string | null
          category?: string
          contact?: string | null
          created_at?: string
          department?: string | null
          employee_name?: string | null
          gradeset?: string | null
          id?: string
          key_lock_type?: string | null
          locker_location_by_row?: string | null
          locker_number?: string
          locker_row?: string | null
          locker_unit?: string | null
          national_id?: string | null
          reason_category?: string | null
          reason_code?: string | null
          remarks?: string | null
          site_id?: string
          source_filename?: string | null
          status?: string | null
          termination_date?: string | null
          termination_type?: string | null
          updated_at?: string
          work_location?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "locker_occupancy_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      locker_sharers: {
        Row: {
          added_at: string
          added_by: string | null
          added_by_email: string | null
          badge_number: string
          employee_name: string
          ended_at: string | null
          ended_by: string | null
          ended_by_email: string | null
          ended_kind: string | null
          ended_reason: string | null
          id: string
          locker_id: string
          locker_number: string
          national_id: string | null
          reason_category: string | null
          reason_code: string | null
          site_id: string
          termination_date: string | null
          termination_type: string | null
          work_location: string | null
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string | null
          added_by_email?: string | null
          badge_number: string
          employee_name: string
          ended_at?: string | null
          ended_by?: string | null
          ended_by_email?: string | null
          ended_kind?: string | null
          ended_reason?: string | null
          id?: string
          locker_id: string
          locker_number: string
          national_id?: string | null
          reason_category?: string | null
          reason_code?: string | null
          site_id: string
          termination_date?: string | null
          termination_type?: string | null
          work_location?: string | null
        }
        Update: {
          added_at?: string
          added_by?: string | null
          added_by_email?: string | null
          badge_number?: string
          employee_name?: string
          ended_at?: string | null
          ended_by?: string | null
          ended_by_email?: string | null
          ended_kind?: string | null
          ended_reason?: string | null
          id?: string
          locker_id?: string
          locker_number?: string
          national_id?: string | null
          reason_category?: string | null
          reason_code?: string | null
          site_id?: string
          termination_date?: string | null
          termination_type?: string | null
          work_location?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "locker_sharers_locker_id_fkey"
            columns: ["locker_id"]
            isOneToOne: false
            referencedRelation: "lockers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locker_sharers_locker_id_fkey"
            columns: ["locker_id"]
            isOneToOne: false
            referencedRelation: "lockers_masked"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locker_sharers_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      lockers: {
        Row: {
          badge_number: string | null
          batch_intake: string | null
          category: string | null
          created_at: string
          custom_status: string | null
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          employee_name: string | null
          id: string
          is_shared: boolean
          key_lock: string | null
          location: string
          locker_number: string
          map_location: string | null
          max_sharers: number
          national_id: string | null
          physical_key_status: Database["public"]["Enums"]["key_status"] | null
          remark: string | null
          row_label: string | null
          sharer_count: number
          site_id: string
          spare_key_status: Database["public"]["Enums"]["key_status"] | null
          spare_key_taken: number
          spare_key_total: number | null
          status: Database["public"]["Enums"]["locker_status"]
          unit_type: string | null
          updated_at: string
          work_location: string | null
        }
        ComputedFields: never
        Insert: {
          badge_number?: string | null
          batch_intake?: string | null
          category?: string | null
          created_at?: string
          custom_status?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          employee_name?: string | null
          id?: string
          is_shared?: boolean
          key_lock?: string | null
          location: string
          locker_number: string
          map_location?: string | null
          max_sharers?: number
          national_id?: string | null
          physical_key_status?: Database["public"]["Enums"]["key_status"] | null
          remark?: string | null
          row_label?: string | null
          sharer_count?: number
          site_id?: string
          spare_key_status?: Database["public"]["Enums"]["key_status"] | null
          spare_key_taken?: number
          spare_key_total?: number | null
          status?: Database["public"]["Enums"]["locker_status"]
          unit_type?: string | null
          updated_at?: string
          work_location?: string | null
        }
        Update: {
          badge_number?: string | null
          batch_intake?: string | null
          category?: string | null
          created_at?: string
          custom_status?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          employee_name?: string | null
          id?: string
          is_shared?: boolean
          key_lock?: string | null
          location?: string
          locker_number?: string
          map_location?: string | null
          max_sharers?: number
          national_id?: string | null
          physical_key_status?: Database["public"]["Enums"]["key_status"] | null
          remark?: string | null
          row_label?: string | null
          sharer_count?: number
          site_id?: string
          spare_key_status?: Database["public"]["Enums"]["key_status"] | null
          spare_key_taken?: number
          spare_key_total?: number | null
          status?: Database["public"]["Enums"]["locker_status"]
          unit_type?: string | null
          updated_at?: string
          work_location?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lockers_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      map_layouts: {
        Row: {
          id: string
          layout: NonNullable<Json>
          site_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id: string
          layout: NonNullable<Json>
          site_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: string
          layout?: NonNullable<Json>
          site_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "map_layouts_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: true
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      national_id_access_log: {
        Row: {
          accessed_at: string
          id: string
          record_id: string
          site_id: string
          table_name: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accessed_at?: string
          id?: string
          record_id: string
          site_id?: string
          table_name: string
          user_id: string
        }
        Update: {
          accessed_at?: string
          id?: string
          record_id?: string
          site_id?: string
          table_name?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "national_id_access_log_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      owner_audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          created_at: string
          detail: string | null
          event_type: string
          id: string
          target_email: string | null
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          detail?: string | null
          event_type: string
          id?: string
          target_email?: string | null
          target_user_id?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          detail?: string | null
          event_type?: string
          id?: string
          target_email?: string | null
          target_user_id?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          is_owner: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          is_owner?: boolean
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          is_owner?: boolean
        }
        Relationships: []
      }
      site_categories: {
        Row: {
          code: string
          label: string
          site_id: string
          sort_order: number
          units_per_cabinet: number | null
        }
        ComputedFields: never
        Insert: {
          code: string
          label: string
          site_id: string
          sort_order?: number
          units_per_cabinet?: number | null
        }
        Update: {
          code?: string
          label?: string
          site_id?: string
          sort_order?: number
          units_per_cabinet?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "site_categories_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      sites: {
        Row: {
          active: boolean
          allow_shared_lockers: boolean
          category_scheme: string
          code: string
          created_at: string
          id: string
          name: string
          sort_order: number
          track_spare_key_qty: boolean
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          allow_shared_lockers?: boolean
          category_scheme?: string
          code: string
          created_at?: string
          id?: string
          name: string
          sort_order?: number
          track_spare_key_qty?: boolean
        }
        Update: {
          active?: boolean
          allow_shared_lockers?: boolean
          category_scheme?: string
          code?: string
          created_at?: string
          id?: string
          name?: string
          sort_order?: number
          track_spare_key_qty?: boolean
        }
        Relationships: []
      }
      spare_key_log: {
        Row: {
          action: string
          changed_at: string
          changed_by: string | null
          changed_by_email: string | null
          id: string
          locker_id: string | null
          locker_number: string
          note: string | null
          quantity: number
          site_id: string
          taken_after: number
          taken_before: number
          taken_by_badge: string | null
          taken_by_name: string | null
          total_after: number | null
          total_before: number | null
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_at?: string
          changed_by?: string | null
          changed_by_email?: string | null
          id?: string
          locker_id?: string | null
          locker_number: string
          note?: string | null
          quantity?: number
          site_id: string
          taken_after?: number
          taken_before?: number
          taken_by_badge?: string | null
          taken_by_name?: string | null
          total_after?: number | null
          total_before?: number | null
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string | null
          changed_by_email?: string | null
          id?: string
          locker_id?: string | null
          locker_number?: string
          note?: string | null
          quantity?: number
          site_id?: string
          taken_after?: number
          taken_before?: number
          taken_by_badge?: string | null
          taken_by_name?: string | null
          total_after?: number | null
          total_before?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "spare_key_log_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      status_change_log: {
        Row: {
          changed_by: string
          changed_by_email: string | null
          created_at: string
          id: string
          locker_id: string | null
          locker_number: string
          new_status: string
          previous_status: string | null
          site_id: string
          source: string
        }
        ComputedFields: never
        Insert: {
          changed_by: string
          changed_by_email?: string | null
          created_at?: string
          id?: string
          locker_id?: string | null
          locker_number: string
          new_status: string
          previous_status?: string | null
          site_id?: string
          source?: string
        }
        Update: {
          changed_by?: string
          changed_by_email?: string | null
          created_at?: string
          id?: string
          locker_id?: string | null
          locker_number?: string
          new_status?: string
          previous_status?: string | null
          site_id?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "status_change_log_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      support_bulk_actions: {
        Row: {
          action: string
          affected_count: number
          created_at: string
          id: string
          new_status: string | null
          notify_requested: boolean
          performed_by: string
          performed_by_email: string | null
          previous_status: string | null
          site_id: string
          ticket_ids: string[]
          ticket_numbers: string[]
        }
        ComputedFields: never
        Insert: {
          action: string
          affected_count?: number
          created_at?: string
          id?: string
          new_status?: string | null
          notify_requested?: boolean
          performed_by: string
          performed_by_email?: string | null
          previous_status?: string | null
          site_id?: string
          ticket_ids?: string[]
          ticket_numbers?: string[]
        }
        Update: {
          action?: string
          affected_count?: number
          created_at?: string
          id?: string
          new_status?: string | null
          notify_requested?: boolean
          performed_by?: string
          performed_by_email?: string | null
          previous_status?: string | null
          site_id?: string
          ticket_ids?: string[]
          ticket_numbers?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "support_bulk_actions_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      support_request_replies: {
        Row: {
          attachment_path: string | null
          author_id: string | null
          author_name: string | null
          author_role: string
          channel: string
          created_at: string
          id: string
          message: string
          request_id: string
          site_id: string
        }
        ComputedFields: never
        Insert: {
          attachment_path?: string | null
          author_id?: string | null
          author_name?: string | null
          author_role: string
          channel?: string
          created_at?: string
          id?: string
          message: string
          request_id: string
          site_id?: string
        }
        Update: {
          attachment_path?: string | null
          author_id?: string | null
          author_name?: string | null
          author_role?: string
          channel?: string
          created_at?: string
          id?: string
          message?: string
          request_id?: string
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_request_replies_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "support_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_request_replies_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      support_requests: {
        Row: {
          badge_number: string
          client_ip: unknown
          contact_number: string
          created_at: string
          id: string
          locker_number: string | null
          message: string
          name: string
          request_type: Database["public"]["Enums"]["support_request_type"]
          resolved_at: string | null
          resolved_by: string | null
          site_id: string
          status: Database["public"]["Enums"]["support_request_status"]
          ticket_number: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          badge_number: string
          client_ip?: unknown
          contact_number: string
          created_at?: string
          id?: string
          locker_number?: string | null
          message: string
          name: string
          request_type: Database["public"]["Enums"]["support_request_type"]
          resolved_at?: string | null
          resolved_by?: string | null
          site_id?: string
          status?: Database["public"]["Enums"]["support_request_status"]
          ticket_number?: string
          updated_at?: string
        }
        Update: {
          badge_number?: string
          client_ip?: unknown
          contact_number?: string
          created_at?: string
          id?: string
          locker_number?: string | null
          message?: string
          name?: string
          request_type?: Database["public"]["Enums"]["support_request_type"]
          resolved_at?: string | null
          resolved_by?: string | null
          site_id?: string
          status?: Database["public"]["Enums"]["support_request_status"]
          ticket_number?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_requests_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      terminations: {
        Row: {
          badge_number: string | null
          created_at: string
          employee_name: string | null
          id: string
          location: string | null
          locker_id: string | null
          locker_number: string
          prior_badge_number: string | null
          prior_employee_name: string | null
          prior_status: Database["public"]["Enums"]["locker_status"] | null
          reason: string | null
          reason_category: string | null
          reason_code: string | null
          reason_detail: string | null
          row_label: string | null
          site_id: string
          terminated_by: string
          terminated_by_email: string | null
          termination_date: string
          termination_type: string | null
          undone_at: string | null
          undone_by: string | null
        }
        ComputedFields: never
        Insert: {
          badge_number?: string | null
          created_at?: string
          employee_name?: string | null
          id?: string
          location?: string | null
          locker_id?: string | null
          locker_number: string
          prior_badge_number?: string | null
          prior_employee_name?: string | null
          prior_status?: Database["public"]["Enums"]["locker_status"] | null
          reason?: string | null
          reason_category?: string | null
          reason_code?: string | null
          reason_detail?: string | null
          row_label?: string | null
          site_id?: string
          terminated_by: string
          terminated_by_email?: string | null
          termination_date: string
          termination_type?: string | null
          undone_at?: string | null
          undone_by?: string | null
        }
        Update: {
          badge_number?: string | null
          created_at?: string
          employee_name?: string | null
          id?: string
          location?: string | null
          locker_id?: string | null
          locker_number?: string
          prior_badge_number?: string | null
          prior_employee_name?: string | null
          prior_status?: Database["public"]["Enums"]["locker_status"] | null
          reason?: string | null
          reason_category?: string | null
          reason_code?: string | null
          reason_detail?: string | null
          row_label?: string | null
          site_id?: string
          terminated_by?: string
          terminated_by_email?: string | null
          termination_date?: string
          termination_type?: string | null
          undone_at?: string | null
          undone_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "terminations_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      transfer_swap_history: {
        Row: {
          badge_a: string | null
          badge_b: string | null
          created_at: string
          employee_a: string | null
          employee_b: string | null
          event_type: string
          id: string
          locker_number: string
          national_id_a: string | null
          national_id_b: string | null
          occurred_on: string
          old_locker_action: string | null
          other_locker_number: string | null
          performed_by: string | null
          performed_by_email: string | null
          site_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          badge_a?: string | null
          badge_b?: string | null
          created_at?: string
          employee_a?: string | null
          employee_b?: string | null
          event_type: string
          id?: string
          locker_number: string
          national_id_a?: string | null
          national_id_b?: string | null
          occurred_on?: string
          old_locker_action?: string | null
          other_locker_number?: string | null
          performed_by?: string | null
          performed_by_email?: string | null
          site_id?: string
          updated_at?: string
        }
        Update: {
          badge_a?: string | null
          badge_b?: string | null
          created_at?: string
          employee_a?: string | null
          employee_b?: string | null
          event_type?: string
          id?: string
          locker_number?: string
          national_id_a?: string | null
          national_id_b?: string | null
          occurred_on?: string
          old_locker_action?: string | null
          other_locker_number?: string | null
          performed_by?: string | null
          performed_by_email?: string | null
          site_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "transfer_swap_history_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      transfer_swap_history_clears: {
        Row: {
          created_at: string
          from_date: string
          id: string
          performed_by: string
          performed_by_email: string | null
          removed_count: number
          site_id: string
          to_date: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_date: string
          id?: string
          performed_by: string
          performed_by_email?: string | null
          removed_count?: number
          site_id?: string
          to_date: string
        }
        Update: {
          created_at?: string
          from_date?: string
          id?: string
          performed_by?: string
          performed_by_email?: string | null
          removed_count?: number
          site_id?: string
          to_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "transfer_swap_history_clears_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      upload_history: {
        Row: {
          active_count: number | null
          created_at: string
          filename: string | null
          id: string
          resigned_count: number | null
          rows_processed: number | null
          site_id: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          active_count?: number | null
          created_at?: string
          filename?: string | null
          id?: string
          resigned_count?: number | null
          rows_processed?: number | null
          site_id?: string
          uploaded_by?: string | null
        }
        Update: {
          active_count?: number | null
          created_at?: string
          filename?: string | null
          id?: string
          resigned_count?: number | null
          rows_processed?: number | null
          site_id?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "upload_history_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      user_permissions: {
        Row: {
          created_at: string
          granted_by: string | null
          id: string
          permission: Database["public"]["Enums"]["app_permission"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          granted_by?: string | null
          id?: string
          permission: Database["public"]["Enums"]["app_permission"]
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          id?: string
          permission?: Database["public"]["Enums"]["app_permission"]
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_site_access: {
        Row: {
          created_at: string
          granted_by: string | null
          id: string
          site_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          granted_by?: string | null
          id?: string
          site_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          id?: string
          site_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_site_access_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_site_access_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_sites: {
        Row: {
          assigned_by: string | null
          site_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          site_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          assigned_by?: string | null
          site_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_sites_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_sites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      locker_occupancy_masked: {
        Row: {
          badge_number: string | null
          batch_intake_date: string | null
          category: string | null
          contact: string | null
          created_at: string | null
          department: string | null
          employee_name: string | null
          gradeset: string | null
          id: string | null
          key_lock_type: string | null
          locker_location_by_row: string | null
          locker_number: string | null
          locker_row: string | null
          locker_unit: string | null
          national_id: string | null
          reason_category: string | null
          reason_code: string | null
          remarks: string | null
          site_id: string | null
          source_filename: string | null
          status: string | null
          termination_date: string | null
          termination_type: string | null
          updated_at: string | null
          work_location: string | null
        }
        ComputedFields: never
        Insert: {
          badge_number?: string | null
          batch_intake_date?: string | null
          category?: string | null
          contact?: string | null
          created_at?: string | null
          department?: string | null
          employee_name?: string | null
          gradeset?: string | null
          id?: string | null
          key_lock_type?: string | null
          locker_location_by_row?: string | null
          locker_number?: string | null
          locker_row?: string | null
          locker_unit?: string | null
          national_id?: never
          reason_category?: string | null
          reason_code?: string | null
          remarks?: string | null
          site_id?: string | null
          source_filename?: string | null
          status?: string | null
          termination_date?: string | null
          termination_type?: string | null
          updated_at?: string | null
          work_location?: string | null
        }
        Update: {
          badge_number?: string | null
          batch_intake_date?: string | null
          category?: string | null
          contact?: string | null
          created_at?: string | null
          department?: string | null
          employee_name?: string | null
          gradeset?: string | null
          id?: string | null
          key_lock_type?: string | null
          locker_location_by_row?: string | null
          locker_number?: string | null
          locker_row?: string | null
          locker_unit?: string | null
          national_id?: never
          reason_category?: string | null
          reason_code?: string | null
          remarks?: string | null
          site_id?: string | null
          source_filename?: string | null
          status?: string | null
          termination_date?: string | null
          termination_type?: string | null
          updated_at?: string | null
          work_location?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "locker_occupancy_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      lockers_masked: {
        Row: {
          badge_number: string | null
          batch_intake: string | null
          category: string | null
          created_at: string | null
          custom_status: string | null
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          employee_name: string | null
          id: string | null
          is_shared: boolean | null
          key_lock: string | null
          location: string | null
          locker_number: string | null
          map_location: string | null
          max_sharers: number | null
          national_id: string | null
          physical_key_status: Database["public"]["Enums"]["key_status"] | null
          remark: string | null
          row_label: string | null
          sharer_count: number | null
          site_id: string | null
          spare_key_status: Database["public"]["Enums"]["key_status"] | null
          spare_key_taken: number | null
          spare_key_total: number | null
          status: Database["public"]["Enums"]["locker_status"] | null
          unit_type: string | null
          updated_at: string | null
          work_location: string | null
        }
        ComputedFields: never
        Insert: {
          badge_number?: string | null
          batch_intake?: string | null
          category?: string | null
          created_at?: string | null
          custom_status?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          employee_name?: string | null
          id?: string | null
          is_shared?: boolean | null
          key_lock?: string | null
          location?: string | null
          locker_number?: string | null
          map_location?: string | null
          max_sharers?: number | null
          national_id?: never
          physical_key_status?: Database["public"]["Enums"]["key_status"] | null
          remark?: string | null
          row_label?: string | null
          sharer_count?: number | null
          site_id?: string | null
          spare_key_status?: Database["public"]["Enums"]["key_status"] | null
          spare_key_taken?: number | null
          spare_key_total?: number | null
          status?: Database["public"]["Enums"]["locker_status"] | null
          unit_type?: string | null
          updated_at?: string | null
          work_location?: string | null
        }
        Update: {
          badge_number?: string | null
          batch_intake?: string | null
          category?: string | null
          created_at?: string | null
          custom_status?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          employee_name?: string | null
          id?: string | null
          is_shared?: boolean | null
          key_lock?: string | null
          location?: string | null
          locker_number?: string | null
          map_location?: string | null
          max_sharers?: number | null
          national_id?: never
          physical_key_status?: Database["public"]["Enums"]["key_status"] | null
          remark?: string | null
          row_label?: string | null
          sharer_count?: number | null
          site_id?: string | null
          spare_key_status?: Database["public"]["Enums"]["key_status"] | null
          spare_key_taken?: number | null
          spare_key_total?: number | null
          status?: Database["public"]["Enums"]["locker_status"] | null
          unit_type?: string | null
          updated_at?: string | null
          work_location?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lockers_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      add_locker_sharer: {
        Args: {
          _badge_number: string
          _employee_name: string
          _locker_id: string
          _national_id?: string
          _work_location?: string
        }
        Returns: Json
      }
      add_support_ticket_reply_public: {
        Args: {
          _badge: string
          _message: string
          _site_code?: string
          _ticket: string
        }
        Returns: string
      }
      approve_duplicate_resolution: {
        Args: { _claim_id: string }
        Returns: Json
      }
      approve_multiple_locker_exception: {
        Args: {
          _badge_number: string
          _full_name: string
          _locker_numbers: string[]
          _notes: string
          _site_id?: string
        }
        Returns: string
      }
      bulk_spare_key_status: { Args: { _changes: Json }; Returns: Json }
      bulk_status_locker_change: {
        Args: {
          _number: string
          _site_id?: string
          _status: Database["public"]["Enums"]["locker_status"]
        }
        Returns: {
          badge_number: string | null
          batch_intake: string | null
          category: string | null
          created_at: string
          custom_status: string | null
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          employee_name: string | null
          id: string
          is_shared: boolean
          key_lock: string | null
          location: string
          locker_number: string
          map_location: string | null
          max_sharers: number
          national_id: string | null
          physical_key_status: Database["public"]["Enums"]["key_status"] | null
          remark: string | null
          row_label: string | null
          sharer_count: number
          site_id: string
          spare_key_status: Database["public"]["Enums"]["key_status"] | null
          spare_key_taken: number
          spare_key_total: number | null
          status: Database["public"]["Enums"]["locker_status"]
          unit_type: string | null
          updated_at: string
          work_location: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "lockers"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      can_access_lockers: { Args: { _user_id: string }; Returns: boolean }
      can_access_ticket_attachment: {
        Args: { _name: string }
        Returns: boolean
      }
      can_view_national_id: { Args: { _user_id: string }; Returns: boolean }
      count_occupancy_drift: { Args: { _site_id?: string }; Returns: Json }
      current_site_id: { Args: Record<PropertyKey, never>; Returns: string }
      default_site_id: { Args: Record<PropertyKey, never>; Returns: string }
      delete_terminated_occupancy_rows: {
        Args: { ids: string[] }
        Returns: number
      }
      derive_occ_category: { Args: { _raw: string }; Returns: string }
      end_locker_sharer: {
        Args: {
          _reason: string
          _reason_category?: string
          _reason_code?: string
          _sharer_id: string
          _termination_date?: string
          _termination_type?: string
        }
        Returns: Json
      }
      find_duplicate_active_occupants: {
        Args: { _site_id?: string }
        Returns: {
          badge_key: string
          badge_number: string
          batch_intake_date: string
          category: string
          employee_name: string
          id: string
          locker_number: string
          national_id: string
          status: string
        }[]
      }
      find_duplicate_terminated: {
        Args: { _site_id?: string; match_by?: string }
        Returns: {
          badge_number: string
          created_at: string
          employee_name: string
          group_key: string
          id: string
          locker_number: string
          national_id_masked: string
          source: string
          termination_date: string
        }[]
      }
      gen_support_ticket_number: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_support_ticket_public: {
        Args: { _badge: string; _site_code?: string; _ticket: string }
        Returns: Json
      }
      get_termination_history_masked: {
        Args: { _locker_number: string; _site_id?: string }
        Returns: Json
      }
      granted_site_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      has_permission: {
        Args: {
          _permission: Database["public"]["Enums"]["app_permission"]
          _user_id: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      has_site_access: { Args: { _site_id: string }; Returns: boolean }
      insert_terminated_occupancy_if_absent: {
        Args: { _row: Json }
        Returns: {
          badge_number: string | null
          batch_intake_date: string | null
          category: string
          contact: string | null
          created_at: string
          department: string | null
          employee_name: string | null
          gradeset: string | null
          id: string
          key_lock_type: string | null
          locker_location_by_row: string | null
          locker_number: string
          locker_row: string | null
          locker_unit: string | null
          national_id: string | null
          reason_category: string | null
          reason_code: string | null
          remarks: string | null
          site_id: string
          source_filename: string | null
          status: string | null
          termination_date: string | null
          termination_type: string | null
          updated_at: string
          work_location: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "locker_occupancy"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      is_owner: { Args: { _user_id: string }; Returns: boolean }
      list_my_sites: {
        Args: Record<PropertyKey, never>
        Returns: {
          code: string
          id: string
          locker_count: number
          name: string
          occupant_count: number
          sort_order: number
        }[]
      }
      locker_change_admins: { Args: { _site_id?: string }; Returns: string[] }
      locker_facets: { Args: { _site_id?: string }; Returns: Json }
      locker_number_format_ok: {
        Args: { _number: string; _site_id: string }
        Returns: boolean
      }
      locker_sharers_masked_rows: {
        Args: { _site_id?: string }
        Returns: {
          added_at: string
          added_by_email: string
          badge_number: string
          employee_name: string
          ended_at: string
          ended_by_email: string
          ended_kind: string
          ended_reason: string
          id: string
          locker_id: string
          locker_number: string
          national_id: string
          reason_category: string
          reason_code: string
          site_id: string
          termination_date: string
          termination_type: string
          work_location: string
        }[]
      }
      locker_sort_text: { Args: { _raw: string }; Returns: string }
      log_owner_blocked_attempt: {
        Args: { _action: string; _detail?: string; _target_user_id: string }
        Returns: undefined
      }
      lookup_ip_needs_review: {
        Args: { _at: string; _ip: string; _site_id?: string }
        Returns: boolean
      }
      mask_locker_change_nid: { Args: { v: string }; Returns: string }
      mask_national_id: { Args: { _nid: string }; Returns: string }
      occupancy_facets: { Args: { _site_id?: string }; Returns: Json }
      plant_categories: { Args: { _site_id?: string }; Returns: Json }
      reclassify_lockers: {
        Args: { _category: string; _locker_ids: string[] }
        Returns: Json
      }
      request_site_id: { Args: Record<PropertyKey, never>; Returns: string }
      resolve_site: { Args: { _site_id?: string }; Returns: string }
      reveal_national_id: {
        Args: { _record_id: string; _table_name: string }
        Returns: string
      }
      search_locker_changes: {
        Args: {
          _admin?: string
          _before?: string
          _field?: string
          _from?: string
          _locker_id?: string
          _offset?: number
          _recent?: boolean
          _search?: string
          _site_id?: string
        }
        Returns: Json
      }
      search_lockers: {
        Args: {
          _category?: string
          _key_lock?: string
          _limit?: number
          _location?: string
          _location_in?: string[]
          _missing_badge?: boolean
          _missing_nid?: boolean
          _offset?: number
          _search?: string
          _shared?: boolean
          _site_id?: string
          _sort_col?: string
          _sort_dir?: string
          _status?: string
          _status_in?: string[]
        }
        Returns: Json
      }
      search_lookup_attempts: {
        Args: {
          _before?: string
          _from?: string
          _offset?: number
          _result?: string
          _search?: string
          _site_id?: string
        }
        Returns: Json
      }
      search_occupancy: {
        Args: {
          _category?: string
          _limit?: number
          _location?: string
          _offset?: number
          _reason?: string
          _search?: string
          _site_id?: string
          _sort_col?: string
          _sort_dir?: string
          _status?: string
        }
        Returns: Json
      }
      search_occupancy_legacy: {
        Args: {
          _category?: string
          _limit?: number
          _location?: string
          _offset?: number
          _search?: string
          _sort_col?: string
          _sort_dir?: string
          _status?: string
        }
        Returns: Json
      }
      search_spare_keys: {
        Args: {
          _category?: string
          _limit?: number
          _location?: string
          _offset?: number
          _out_of_keys?: boolean
          _search?: string
          _site_id?: string
          _spare?: string
        }
        Returns: Json
      }
      set_locker_shared: {
        Args: { _locker_id: string; _shared: boolean }
        Returns: Json
      }
      set_user_owner: {
        Args: { _is_owner: boolean; _target_user_id: string }
        Returns: undefined
      }
      sharer_locker_ids: {
        Args: { _search: string; _site_id: string }
        Returns: string[]
      }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      site_allows_shared: { Args: { _site_id: string }; Returns: boolean }
      site_id_from_code: { Args: { _code: string }; Returns: string }
      site_tracks_spare_keys: { Args: { _site_id: string }; Returns: boolean }
      spare_key_apply: {
        Args: {
          _action: string
          _badge: string
          _locker_id: string
          _name: string
          _note: string
          _qty: number
          _total: number
        }
        Returns: Json
      }
      spare_key_bulk_set_total: {
        Args: { _changes: Json; _note?: string }
        Returns: Json
      }
      spare_key_return: {
        Args: { _locker_id: string; _note?: string; _qty?: number }
        Returns: Json
      }
      spare_key_set_total: {
        Args: { _locker_id: string; _note?: string; _total: number }
        Returns: Json
      }
      spare_key_status_for: {
        Args: {
          _current: Database["public"]["Enums"]["key_status"]
          _taken: number
          _total: number
        }
        Returns: Database["public"]["Enums"]["key_status"]
      }
      spare_key_take: {
        Args: {
          _badge?: string
          _locker_id: string
          _name?: string
          _note?: string
          _qty?: number
        }
        Returns: Json
      }
      submit_locker_identity_claim: {
        Args: {
          _badge_number: string
          _claim_type: Database["public"]["Enums"]["locker_claim_type"]
          _contact_number: string
          _full_name: string
          _ip: string
          _location: string
          _locker_number: string
          _other_locker_numbers: string[]
          _site_code?: string
          _source?: string
          _still_using: boolean
        }
        Returns: Json
      }
      submit_support_request: {
        Args: {
          _badge_number: string
          _contact_number: string
          _ip: string
          _locker_number: string
          _message: string
          _name: string
          _request_type: Database["public"]["Enums"]["support_request_type"]
          _site_code?: string
        }
        Returns: Json
      }
      swap_lockers: { Args: { _a_id: string; _b_id: string }; Returns: Json }
      terminate_locker_atomic: {
        Args: {
          _locker_id: string
          _new_status?: Database["public"]["Enums"]["locker_status"]
          _reason: string
          _reason_category?: string
          _reason_code?: string
          _reason_detail?: string
          _termination_date: string
          _termination_type?: string
        }
        Returns: Json
      }
      terminate_locker_atomic_legacy: {
        Args: {
          _locker_id: string
          _new_status?: Database["public"]["Enums"]["locker_status"]
          _reason: string
          _termination_date: string
        }
        Returns: Json
      }
      terminate_shared_locker_promote: {
        Args: {
          _locker_id: string
          _reason: string
          _reason_category?: string
          _reason_code?: string
          _reason_detail?: string
          _sharer_id: string
          _termination_date: string
          _termination_type?: string
        }
        Returns: Json
      }
      terminate_shared_locker_promote_masked: {
        Args: { _result: Json }
        Returns: Json
      }
      terminate_shared_locker_promote_raw: {
        Args: {
          _locker_id: string
          _reason: string
          _reason_category?: string
          _reason_code?: string
          _reason_detail?: string
          _sharer_id: string
          _termination_date: string
          _termination_type?: string
        }
        Returns: Json
      }
      transfer_locker: {
        Args: { _from_id: string; _old_action: string; _to_id: string }
        Returns: Json
      }
      user_site_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
    }
    Enums: {
      app_permission:
        | "locker_management"
        | "termination_actions"
        | "upload_roster"
        | "run_automation"
        | "page_map"
        | "page_lockers"
        | "page_spare_keys"
        | "page_occupancy"
        | "page_duplicates"
        | "page_operations"
        | "page_reconcile"
        | "page_upload"
        | "view_national_id"
        | "manage_support_requests"
        | "manage_locker_claims"
        | "page_support_requests"
      app_role: "admin" | "viewer"
      key_status:
        | "available"
        | "missing"
        | "with_employee"
        | "damaged"
        | "unknown"
        | "taken"
        | "taken_for_cleaning"
      locker_claim_status: "pending" | "approved" | "rejected"
      locker_claim_type: "unknown_owner" | "multiple_locker"
      locker_status:
        | "active"
        | "empty"
        | "repair"
        | "unknown"
        | "cleaning"
        | "broken_door"
        | "on_hold"
        | "reserved"
        | "find_spare_key"
        | "returning_locker"
        | "reset"
        | "done_reset"
      support_request_status: "new" | "in_progress" | "resolved"
      support_request_type: "transfer_locker" | "cant_find_locker" | "other"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_permission: [
        "locker_management",
        "termination_actions",
        "upload_roster",
        "run_automation",
        "page_map",
        "page_lockers",
        "page_spare_keys",
        "page_occupancy",
        "page_duplicates",
        "page_operations",
        "page_reconcile",
        "page_upload",
        "view_national_id",
        "manage_support_requests",
        "manage_locker_claims",
        "page_support_requests",
      ],
      app_role: ["admin", "viewer"],
      key_status: [
        "available",
        "missing",
        "with_employee",
        "damaged",
        "unknown",
        "taken",
        "taken_for_cleaning",
      ],
      locker_claim_status: ["pending", "approved", "rejected"],
      locker_claim_type: ["unknown_owner", "multiple_locker"],
      locker_status: [
        "active",
        "empty",
        "repair",
        "unknown",
        "cleaning",
        "broken_door",
        "on_hold",
        "reserved",
        "find_spare_key",
        "returning_locker",
        "reset",
        "done_reset",
      ],
      support_request_status: ["new", "in_progress", "resolved"],
      support_request_type: ["transfer_locker", "cant_find_locker", "other"],
    },
  },
} as const

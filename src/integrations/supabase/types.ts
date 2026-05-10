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
      bulk_send_logs: {
        Row: {
          channel: string
          created_at: string
          entity_id: string
          error: string | null
          id: string
          lease_id: string | null
          period_start: string
          receipt_id: string
          recipient: string | null
          status: string
          tenant_id: string
          triggered_by: string | null
        }
        Insert: {
          channel: string
          created_at?: string
          entity_id: string
          error?: string | null
          id?: string
          lease_id?: string | null
          period_start: string
          receipt_id: string
          recipient?: string | null
          status?: string
          tenant_id: string
          triggered_by?: string | null
        }
        Update: {
          channel?: string
          created_at?: string
          entity_id?: string
          error?: string | null
          id?: string
          lease_id?: string | null
          period_start?: string
          receipt_id?: string
          recipient?: string | null
          status?: string
          tenant_id?: string
          triggered_by?: string | null
        }
        Relationships: []
      }
      documents: {
        Row: {
          created_at: string
          entity_id: string
          file_url: string
          id: string
          lease_id: string | null
          mime_type: string | null
          name: string
          property_id: string | null
          size_bytes: number | null
          tenant_id: string | null
        }
        Insert: {
          created_at?: string
          entity_id: string
          file_url: string
          id?: string
          lease_id?: string | null
          mime_type?: string | null
          name: string
          property_id?: string | null
          size_bytes?: number | null
          tenant_id?: string | null
        }
        Update: {
          created_at?: string
          entity_id?: string
          file_url?: string
          id?: string
          lease_id?: string | null
          mime_type?: string | null
          name?: string
          property_id?: string | null
          size_bytes?: number | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documents_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_lease_id_fkey"
            columns: ["lease_id"]
            isOneToOne: false
            referencedRelation: "leases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      entities: {
        Row: {
          contact_email: string | null
          contact_phone: string | null
          country: Database["public"]["Enums"]["country_code"]
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          id: string
          name: string
          owner_user_id: string
          type: Database["public"]["Enums"]["entity_type"]
          updated_at: string
        }
        Insert: {
          contact_email?: string | null
          contact_phone?: string | null
          country: Database["public"]["Enums"]["country_code"]
          created_at?: string
          currency: Database["public"]["Enums"]["currency_code"]
          id?: string
          name: string
          owner_user_id: string
          type?: Database["public"]["Enums"]["entity_type"]
          updated_at?: string
        }
        Update: {
          contact_email?: string | null
          contact_phone?: string | null
          country?: Database["public"]["Enums"]["country_code"]
          created_at?: string
          currency?: Database["public"]["Enums"]["currency_code"]
          id?: string
          name?: string
          owner_user_id?: string
          type?: Database["public"]["Enums"]["entity_type"]
          updated_at?: string
        }
        Relationships: []
      }
      entity_users: {
        Row: {
          created_at: string
          entity_id: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          entity_id: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          entity_id?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entity_users_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount: number
          attachment_url: string | null
          category: Database["public"]["Enums"]["expense_category"]
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          entity_id: string
          id: string
          note: string | null
          property_id: string | null
          spent_on: string
        }
        Insert: {
          amount: number
          attachment_url?: string | null
          category?: Database["public"]["Enums"]["expense_category"]
          created_at?: string
          currency: Database["public"]["Enums"]["currency_code"]
          entity_id: string
          id?: string
          note?: string | null
          property_id?: string | null
          spent_on?: string
        }
        Update: {
          amount?: number
          attachment_url?: string | null
          category?: Database["public"]["Enums"]["expense_category"]
          created_at?: string
          currency?: Database["public"]["Enums"]["currency_code"]
          entity_id?: string
          id?: string
          note?: string | null
          property_id?: string | null
          spent_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "expenses_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      formal_notices: {
        Row: {
          amount_due: number
          channel: string | null
          created_at: string
          created_by: string | null
          currency: string
          deadline_date: string
          entity_id: string
          id: string
          internal_note: string | null
          issued_on: string
          lease_id: string | null
          pdf_url: string | null
          reference: string
          sent_at: string | null
          status: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          amount_due?: number
          channel?: string | null
          created_at?: string
          created_by?: string | null
          currency: string
          deadline_date: string
          entity_id: string
          id?: string
          internal_note?: string | null
          issued_on?: string
          lease_id?: string | null
          pdf_url?: string | null
          reference: string
          sent_at?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          amount_due?: number
          channel?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          deadline_date?: string
          entity_id?: string
          id?: string
          internal_note?: string | null
          issued_on?: string
          lease_id?: string | null
          pdf_url?: string | null
          reference?: string
          sent_at?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          email: string
          entity_id: string
          id: string
          invited_by: string
          role: Database["public"]["Enums"]["app_role"]
          status: Database["public"]["Enums"]["invitation_status"]
          token: string
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email: string
          entity_id: string
          id?: string
          invited_by: string
          role?: Database["public"]["Enums"]["app_role"]
          status?: Database["public"]["Enums"]["invitation_status"]
          token?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email?: string
          entity_id?: string
          id?: string
          invited_by?: string
          role?: Database["public"]["Enums"]["app_role"]
          status?: Database["public"]["Enums"]["invitation_status"]
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitations_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
        ]
      }
      lease_audit_log: {
        Row: {
          changed_by: string | null
          created_at: string
          entity_id: string
          field_name: string
          id: string
          lease_id: string
          new_value: string | null
          note: string | null
          old_value: string | null
        }
        Insert: {
          changed_by?: string | null
          created_at?: string
          entity_id: string
          field_name: string
          id?: string
          lease_id: string
          new_value?: string | null
          note?: string | null
          old_value?: string | null
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          entity_id?: string
          field_name?: string
          id?: string
          lease_id?: string
          new_value?: string | null
          note?: string | null
          old_value?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lease_audit_log_lease_id_fkey"
            columns: ["lease_id"]
            isOneToOne: false
            referencedRelation: "leases"
            referencedColumns: ["id"]
          },
        ]
      }
      leases: {
        Row: {
          charges: number
          contract_url: string | null
          created_at: string
          deposit: number
          due_day: number
          end_date: string | null
          entity_id: string
          frequency: Database["public"]["Enums"]["lease_frequency"]
          housing_aid_amount: number
          housing_aid_enabled: boolean
          housing_aid_end_date: string | null
          housing_aid_mode: string
          housing_aid_payee: string
          housing_aid_start_date: string | null
          housing_aid_type: string | null
          id: string
          notes: string | null
          property_id: string
          reference: string | null
          rent: number
          start_date: string
          status: Database["public"]["Enums"]["lease_status"]
          tenant_id: string
          updated_at: string
        }
        Insert: {
          charges?: number
          contract_url?: string | null
          created_at?: string
          deposit?: number
          due_day?: number
          end_date?: string | null
          entity_id: string
          frequency?: Database["public"]["Enums"]["lease_frequency"]
          housing_aid_amount?: number
          housing_aid_enabled?: boolean
          housing_aid_end_date?: string | null
          housing_aid_mode?: string
          housing_aid_payee?: string
          housing_aid_start_date?: string | null
          housing_aid_type?: string | null
          id?: string
          notes?: string | null
          property_id: string
          reference?: string | null
          rent?: number
          start_date: string
          status?: Database["public"]["Enums"]["lease_status"]
          tenant_id: string
          updated_at?: string
        }
        Update: {
          charges?: number
          contract_url?: string | null
          created_at?: string
          deposit?: number
          due_day?: number
          end_date?: string | null
          entity_id?: string
          frequency?: Database["public"]["Enums"]["lease_frequency"]
          housing_aid_amount?: number
          housing_aid_enabled?: boolean
          housing_aid_end_date?: string | null
          housing_aid_mode?: string
          housing_aid_payee?: string
          housing_aid_start_date?: string | null
          housing_aid_type?: string | null
          id?: string
          notes?: string | null
          property_id?: string
          reference?: string | null
          rent?: number
          start_date?: string
          status?: Database["public"]["Enums"]["lease_status"]
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "leases_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leases_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leases_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      notice_send_logs: {
        Row: {
          channel: string
          created_at: string
          entity_id: string
          error: string | null
          id: string
          lease_id: string | null
          period_start: string
          receipt_id: string
          recipient: string | null
          status: string
          tenant_id: string
          triggered_by: string
          user_id: string | null
        }
        Insert: {
          channel: string
          created_at?: string
          entity_id: string
          error?: string | null
          id?: string
          lease_id?: string | null
          period_start: string
          receipt_id: string
          recipient?: string | null
          status?: string
          tenant_id: string
          triggered_by?: string
          user_id?: string | null
        }
        Update: {
          channel?: string
          created_at?: string
          entity_id?: string
          error?: string | null
          id?: string
          lease_id?: string | null
          period_start?: string
          receipt_id?: string
          recipient?: string | null
          status?: string
          tenant_id?: string
          triggered_by?: string
          user_id?: string | null
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount: number
          attachment_url: string | null
          category: Database["public"]["Enums"]["payment_category"]
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          entity_id: string
          id: string
          lease_id: string | null
          note: string | null
          paid_on: string
          period_end: string | null
          period_start: string | null
          property_id: string | null
          receipt_id: string | null
          tenant_id: string | null
        }
        Insert: {
          amount: number
          attachment_url?: string | null
          category?: Database["public"]["Enums"]["payment_category"]
          created_at?: string
          currency: Database["public"]["Enums"]["currency_code"]
          entity_id: string
          id?: string
          lease_id?: string | null
          note?: string | null
          paid_on?: string
          period_end?: string | null
          period_start?: string | null
          property_id?: string | null
          receipt_id?: string | null
          tenant_id?: string | null
        }
        Update: {
          amount?: number
          attachment_url?: string | null
          category?: Database["public"]["Enums"]["payment_category"]
          created_at?: string
          currency?: Database["public"]["Enums"]["currency_code"]
          entity_id?: string
          id?: string
          lease_id?: string | null
          note?: string | null
          paid_on?: string
          period_end?: string | null
          period_start?: string | null
          property_id?: string | null
          receipt_id?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_lease_id_fkey"
            columns: ["lease_id"]
            isOneToOne: false
            referencedRelation: "leases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      properties: {
        Row: {
          address: string | null
          air_conditioning: boolean
          balcony: boolean
          bathrooms: number | null
          bedrooms: number | null
          charges: number
          city: string | null
          country: Database["public"]["Enums"]["country_code"]
          cover_url: string | null
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          entity_id: string
          equipped_kitchen: boolean
          floor: number | null
          furnished: boolean
          global_status: string | null
          id: string
          name: string
          neighborhood: string | null
          notes: string | null
          parent_property_id: string | null
          parking: boolean
          rent: number
          rooms: number | null
          status: Database["public"]["Enums"]["property_status"]
          subtype: string | null
          surface_sqm: number | null
          type: Database["public"]["Enums"]["property_type"]
          updated_at: string
        }
        Insert: {
          address?: string | null
          air_conditioning?: boolean
          balcony?: boolean
          bathrooms?: number | null
          bedrooms?: number | null
          charges?: number
          city?: string | null
          country: Database["public"]["Enums"]["country_code"]
          cover_url?: string | null
          created_at?: string
          currency: Database["public"]["Enums"]["currency_code"]
          entity_id: string
          equipped_kitchen?: boolean
          floor?: number | null
          furnished?: boolean
          global_status?: string | null
          id?: string
          name: string
          neighborhood?: string | null
          notes?: string | null
          parent_property_id?: string | null
          parking?: boolean
          rent?: number
          rooms?: number | null
          status?: Database["public"]["Enums"]["property_status"]
          subtype?: string | null
          surface_sqm?: number | null
          type?: Database["public"]["Enums"]["property_type"]
          updated_at?: string
        }
        Update: {
          address?: string | null
          air_conditioning?: boolean
          balcony?: boolean
          bathrooms?: number | null
          bedrooms?: number | null
          charges?: number
          city?: string | null
          country?: Database["public"]["Enums"]["country_code"]
          cover_url?: string | null
          created_at?: string
          currency?: Database["public"]["Enums"]["currency_code"]
          entity_id?: string
          equipped_kitchen?: boolean
          floor?: number | null
          furnished?: boolean
          global_status?: string | null
          id?: string
          name?: string
          neighborhood?: string | null
          notes?: string | null
          parent_property_id?: string | null
          parking?: boolean
          rent?: number
          rooms?: number | null
          status?: Database["public"]["Enums"]["property_status"]
          subtype?: string | null
          surface_sqm?: number | null
          type?: Database["public"]["Enums"]["property_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "properties_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_parent_property_id_fkey"
            columns: ["parent_property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      receipts: {
        Row: {
          amount: number
          arrears_breakdown: Json | null
          arrears_total: number | null
          auto_generated: boolean
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          custom_message: string | null
          due_date: string | null
          entity_id: string
          id: string
          issued_on: string
          last_sent_at: string | null
          last_sent_channel: string | null
          lease_id: string | null
          number: string | null
          pdf_url: string | null
          period_end: string
          period_start: string
          property_id: string | null
          status: Database["public"]["Enums"]["receipt_status"]
          tenant_id: string | null
          type: Database["public"]["Enums"]["receipt_type"]
          upcoming_amount: number | null
        }
        Insert: {
          amount: number
          arrears_breakdown?: Json | null
          arrears_total?: number | null
          auto_generated?: boolean
          created_at?: string
          currency: Database["public"]["Enums"]["currency_code"]
          custom_message?: string | null
          due_date?: string | null
          entity_id: string
          id?: string
          issued_on?: string
          last_sent_at?: string | null
          last_sent_channel?: string | null
          lease_id?: string | null
          number?: string | null
          pdf_url?: string | null
          period_end: string
          period_start: string
          property_id?: string | null
          status?: Database["public"]["Enums"]["receipt_status"]
          tenant_id?: string | null
          type?: Database["public"]["Enums"]["receipt_type"]
          upcoming_amount?: number | null
        }
        Update: {
          amount?: number
          arrears_breakdown?: Json | null
          arrears_total?: number | null
          auto_generated?: boolean
          created_at?: string
          currency?: Database["public"]["Enums"]["currency_code"]
          custom_message?: string | null
          due_date?: string | null
          entity_id?: string
          id?: string
          issued_on?: string
          last_sent_at?: string | null
          last_sent_channel?: string | null
          lease_id?: string | null
          number?: string | null
          pdf_url?: string | null
          period_end?: string
          period_start?: string
          property_id?: string | null
          status?: Database["public"]["Enums"]["receipt_status"]
          tenant_id?: string | null
          type?: Database["public"]["Enums"]["receipt_type"]
          upcoming_amount?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "receipts_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_lease_id_fkey"
            columns: ["lease_id"]
            isOneToOne: false
            referencedRelation: "leases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      reminder_logs: {
        Row: {
          channel: string
          created_at: string
          currency: string | null
          entity_id: string
          error: string | null
          id: string
          lease_id: string | null
          level: number
          message: string | null
          period_start: string
          receipt_id: string | null
          recipient: string | null
          remaining_amount: number | null
          status: string
          subject: string | null
          tenant_id: string
          triggered_by: string
        }
        Insert: {
          channel: string
          created_at?: string
          currency?: string | null
          entity_id: string
          error?: string | null
          id?: string
          lease_id?: string | null
          level: number
          message?: string | null
          period_start: string
          receipt_id?: string | null
          recipient?: string | null
          remaining_amount?: number | null
          status?: string
          subject?: string | null
          tenant_id: string
          triggered_by?: string
        }
        Update: {
          channel?: string
          created_at?: string
          currency?: string | null
          entity_id?: string
          error?: string | null
          id?: string
          lease_id?: string | null
          level?: number
          message?: string | null
          period_start?: string
          receipt_id?: string | null
          recipient?: string | null
          remaining_amount?: number | null
          status?: string
          subject?: string | null
          tenant_id?: string
          triggered_by?: string
        }
        Relationships: []
      }
      reminder_settings: {
        Row: {
          channel_email: boolean
          channel_whatsapp: boolean
          created_at: string
          custom_messages: Json
          enable_critical: boolean
          enabled: boolean
          entity_id: string
          id: string
          offset_critical: number
          offset_late1: number
          offset_late2: number
          offset_late3: number
          offset_pre: number
          updated_at: string
        }
        Insert: {
          channel_email?: boolean
          channel_whatsapp?: boolean
          created_at?: string
          custom_messages?: Json
          enable_critical?: boolean
          enabled?: boolean
          entity_id: string
          id?: string
          offset_critical?: number
          offset_late1?: number
          offset_late2?: number
          offset_late3?: number
          offset_pre?: number
          updated_at?: string
        }
        Update: {
          channel_email?: boolean
          channel_whatsapp?: boolean
          created_at?: string
          custom_messages?: Json
          enable_critical?: boolean
          enabled?: boolean
          entity_id?: string
          id?: string
          offset_critical?: number
          offset_late1?: number
          offset_late2?: number
          offset_late3?: number
          offset_pre?: number
          updated_at?: string
        }
        Relationships: []
      }
      rent_revisions: {
        Row: {
          created_at: string
          created_by: string | null
          effective_date: string
          entity_id: string
          id: string
          lease_id: string
          new_charges: number
          new_rent: number
          previous_charges: number
          previous_rent: number
          reason: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_date: string
          entity_id: string
          id?: string
          lease_id: string
          new_charges?: number
          new_rent: number
          previous_charges?: number
          previous_rent?: number
          reason?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_date?: string
          entity_id?: string
          id?: string
          lease_id?: string
          new_charges?: number
          new_rent?: number
          previous_charges?: number
          previous_rent?: number
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rent_revisions_lease_id_fkey"
            columns: ["lease_id"]
            isOneToOne: false
            referencedRelation: "leases"
            referencedColumns: ["id"]
          },
        ]
      }
      repayment_allocations: {
        Row: {
          allocated_on: string
          amount: number
          created_at: string
          entity_id: string
          id: string
          note: string | null
          payment_id: string | null
          plan_id: string
        }
        Insert: {
          allocated_on?: string
          amount: number
          created_at?: string
          entity_id: string
          id?: string
          note?: string | null
          payment_id?: string | null
          plan_id: string
        }
        Update: {
          allocated_on?: string
          amount?: number
          created_at?: string
          entity_id?: string
          id?: string
          note?: string | null
          payment_id?: string | null
          plan_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repayment_allocations_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "repayment_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      repayment_plans: {
        Row: {
          created_at: string
          created_by: string | null
          end_date: string | null
          entity_id: string
          id: string
          include_in_rent: boolean
          lease_id: string | null
          monthly_amount: number
          note: string | null
          start_date: string
          status: string
          tenant_id: string
          total_debt: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          entity_id: string
          id?: string
          include_in_rent?: boolean
          lease_id?: string | null
          monthly_amount: number
          note?: string | null
          start_date: string
          status?: string
          tenant_id: string
          total_debt: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          entity_id?: string
          id?: string
          include_in_rent?: boolean
          lease_id?: string | null
          monthly_amount?: number
          note?: string | null
          start_date?: string
          status?: string
          tenant_id?: string
          total_debt?: number
          updated_at?: string
        }
        Relationships: []
      }
      seasonal_bookings: {
        Row: {
          check_in: string
          check_out: string
          cleaning_fee: number
          commission: number
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          entity_id: string
          guest_contact: string | null
          guest_name: string
          id: string
          nights: number | null
          note: string | null
          platform: string | null
          price_per_night: number
          property_id: string
        }
        Insert: {
          check_in: string
          check_out: string
          cleaning_fee?: number
          commission?: number
          created_at?: string
          currency: Database["public"]["Enums"]["currency_code"]
          entity_id: string
          guest_contact?: string | null
          guest_name: string
          id?: string
          nights?: number | null
          note?: string | null
          platform?: string | null
          price_per_night: number
          property_id: string
        }
        Update: {
          check_in?: string
          check_out?: string
          cleaning_fee?: number
          commission?: number
          created_at?: string
          currency?: Database["public"]["Enums"]["currency_code"]
          entity_id?: string
          guest_contact?: string | null
          guest_name?: string
          id?: string
          nights?: number | null
          note?: string | null
          platform?: string | null
          price_per_night?: number
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "seasonal_bookings_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seasonal_bookings_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          country: Database["public"]["Enums"]["country_code"] | null
          created_at: string
          deposit: number | null
          email: string | null
          entity_id: string
          entry_date: string | null
          full_name: string
          id: string
          id_document_url: string | null
          is_former: boolean
          notes: string | null
          phone: string | null
          property_id: string | null
          updated_at: string
        }
        Insert: {
          country?: Database["public"]["Enums"]["country_code"] | null
          created_at?: string
          deposit?: number | null
          email?: string | null
          entity_id: string
          entry_date?: string | null
          full_name: string
          id?: string
          id_document_url?: string | null
          is_former?: boolean
          notes?: string | null
          phone?: string | null
          property_id?: string | null
          updated_at?: string
        }
        Update: {
          country?: Database["public"]["Enums"]["country_code"] | null
          created_at?: string
          deposit?: number | null
          email?: string | null
          entity_id?: string
          entry_date?: string | null
          full_name?: string
          id?: string
          id_document_url?: string | null
          is_former?: boolean
          notes?: string | null
          phone?: string | null
          property_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenants_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenants_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      user_plans: {
        Row: {
          created_at: string
          plan: string
          trial_end: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          plan?: string
          trial_end?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          plan?: string
          trial_end?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_invitation: { Args: { _token: string }; Returns: Json }
      effective_plan: { Args: { _user: string }; Returns: string }
      entity_role: {
        Args: { _entity: string; _user: string }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      has_entity_role: {
        Args: {
          _entity: string
          _roles: Database["public"]["Enums"]["app_role"][]
          _user: string
        }
        Returns: boolean
      }
      is_entity_member: {
        Args: { _entity: string; _user: string }
        Returns: boolean
      }
      receipt_paid_amount: { Args: { _receipt: string }; Returns: number }
      receipt_paid_rent_amount: { Args: { _receipt: string }; Returns: number }
      shares_entity_with: { Args: { _a: string; _b: string }; Returns: boolean }
      tenant_reliability_score: { Args: { _tenant: string }; Returns: number }
    }
    Enums: {
      app_role: "owner" | "manager" | "accountant" | "viewer"
      country_code: "CM" | "FR" | "US" | "CA" | "SN" | "CI" | "GB" | "CH"
      currency_code: "XAF" | "EUR" | "USD" | "CAD" | "XOF" | "GBP" | "CHF"
      entity_type: "individual" | "company"
      expense_category:
        | "maintenance"
        | "taxes"
        | "insurance"
        | "utilities"
        | "cleaning"
        | "other"
      invitation_status: "pending" | "accepted" | "revoked"
      lease_frequency: "monthly" | "weekly" | "nightly"
      lease_status: "active" | "ended" | "archived"
      payment_category:
        | "rent"
        | "deposit"
        | "fees"
        | "seasonal"
        | "other"
        | "aid"
      property_status: "occupied" | "vacant" | "seasonal" | "archived"
      property_type: "apartment" | "house" | "room" | "commercial"
      receipt_status: "draft" | "sent" | "paid"
      receipt_type: "notice" | "receipt"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      app_role: ["owner", "manager", "accountant", "viewer"],
      country_code: ["CM", "FR", "US", "CA", "SN", "CI", "GB", "CH"],
      currency_code: ["XAF", "EUR", "USD", "CAD", "XOF", "GBP", "CHF"],
      entity_type: ["individual", "company"],
      expense_category: [
        "maintenance",
        "taxes",
        "insurance",
        "utilities",
        "cleaning",
        "other",
      ],
      invitation_status: ["pending", "accepted", "revoked"],
      lease_frequency: ["monthly", "weekly", "nightly"],
      lease_status: ["active", "ended", "archived"],
      payment_category: ["rent", "deposit", "fees", "seasonal", "other", "aid"],
      property_status: ["occupied", "vacant", "seasonal", "archived"],
      property_type: ["apartment", "house", "room", "commercial"],
      receipt_status: ["draft", "sent", "paid"],
      receipt_type: ["notice", "receipt"],
    },
  },
} as const

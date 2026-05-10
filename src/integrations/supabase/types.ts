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
    PostgrestVersion: "14.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      AuditLog: {
        Row: {
          action: string
          createdAt: string
          details: string | null
          entity: string | null
          entityId: string | null
          id: string
          userId: string | null
        }
        Insert: {
          action: string
          createdAt?: string
          details?: string | null
          entity?: string | null
          entityId?: string | null
          id: string
          userId?: string | null
        }
        Update: {
          action?: string
          createdAt?: string
          details?: string | null
          entity?: string | null
          entityId?: string | null
          id?: string
          userId?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "AuditLog_userId_fkey"
            columns: ["userId"]
            isOneToOne: false
            referencedRelation: "User"
            referencedColumns: ["id"]
          },
        ]
      }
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
      Contact: {
        Row: {
          address: string | null
          companyName: string
          contactPerson: string | null
          createdAt: string
          email: string | null
          id: string
          mobilePhone: string | null
          niu: string | null
          officePhone: string | null
          priceTier: Database["public"]["Enums"]["PriceTier"]
          rc: string | null
          type: string
          updatedAt: string
          website: string | null
        }
        Insert: {
          address?: string | null
          companyName: string
          contactPerson?: string | null
          createdAt?: string
          email?: string | null
          id: string
          mobilePhone?: string | null
          niu?: string | null
          officePhone?: string | null
          priceTier?: Database["public"]["Enums"]["PriceTier"]
          rc?: string | null
          type?: string
          updatedAt: string
          website?: string | null
        }
        Update: {
          address?: string | null
          companyName?: string
          contactPerson?: string | null
          createdAt?: string
          email?: string | null
          id?: string
          mobilePhone?: string | null
          niu?: string | null
          officePhone?: string | null
          priceTier?: Database["public"]["Enums"]["PriceTier"]
          rc?: string | null
          type?: string
          updatedAt?: string
          website?: string | null
        }
        Relationships: []
      }
      documents: {
        Row: {
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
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
          deleted_at?: string | null
          deleted_by?: string | null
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
          deleted_at?: string | null
          deleted_by?: string | null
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
      edge_function_daily_usage: {
        Row: {
          count: number
          created_at: string
          entity_id: string
          function_name: string
          id: string
          updated_at: string
          usage_date: string
        }
        Insert: {
          count?: number
          created_at?: string
          entity_id: string
          function_name: string
          id?: string
          updated_at?: string
          usage_date?: string
        }
        Update: {
          count?: number
          created_at?: string
          entity_id?: string
          function_name?: string
          id?: string
          updated_at?: string
          usage_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "edge_function_daily_usage_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "entities"
            referencedColumns: ["id"]
          },
        ]
      }
      Employee: {
        Row: {
          createdAt: string
          endDate: string | null
          firstName: string
          id: string
          lastName: string
          monthlySalary: number
          profile: Database["public"]["Enums"]["JobTitle"]
          startDate: string
          updatedAt: string
          userId: string | null
        }
        Insert: {
          createdAt?: string
          endDate?: string | null
          firstName: string
          id: string
          lastName: string
          monthlySalary?: number
          profile: Database["public"]["Enums"]["JobTitle"]
          startDate?: string
          updatedAt: string
          userId?: string | null
        }
        Update: {
          createdAt?: string
          endDate?: string | null
          firstName?: string
          id?: string
          lastName?: string
          monthlySalary?: number
          profile?: Database["public"]["Enums"]["JobTitle"]
          startDate?: string
          updatedAt?: string
          userId?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "Employee_userId_fkey"
            columns: ["userId"]
            isOneToOne: false
            referencedRelation: "User"
            referencedColumns: ["id"]
          },
        ]
      }
      entities: {
        Row: {
          archived_at: string | null
          archived_by: string | null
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
          archived_at?: string | null
          archived_by?: string | null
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
          archived_at?: string | null
          archived_by?: string | null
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
      FinishedProductStock: {
        Row: {
          id: string
          quantity: number
          updatedAt: string
          variantId: string
        }
        Insert: {
          id: string
          quantity?: number
          updatedAt: string
          variantId: string
        }
        Update: {
          id?: string
          quantity?: number
          updatedAt?: string
          variantId?: string
        }
        Relationships: [
          {
            foreignKeyName: "FinishedProductStock_variantId_fkey"
            columns: ["variantId"]
            isOneToOne: false
            referencedRelation: "ProductVariant"
            referencedColumns: ["id"]
          },
        ]
      }
      formal_notices: {
        Row: {
          amount_due: number
          cancelled_at: string | null
          cancelled_by: string | null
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
          cancelled_at?: string | null
          cancelled_by?: string | null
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
          cancelled_at?: string | null
          cancelled_by?: string | null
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
      Ingredient: {
        Row: {
          costPerUnit: number
          createdAt: string
          id: string
          minThreshold: number
          name: string
          stock: number
          unit: Database["public"]["Enums"]["Unit"]
          updatedAt: string
        }
        Insert: {
          costPerUnit?: number
          createdAt?: string
          id: string
          minThreshold?: number
          name: string
          stock?: number
          unit: Database["public"]["Enums"]["Unit"]
          updatedAt: string
        }
        Update: {
          costPerUnit?: number
          createdAt?: string
          id?: string
          minThreshold?: number
          name?: string
          stock?: number
          unit?: Database["public"]["Enums"]["Unit"]
          updatedAt?: string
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
          expires_at: string | null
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
          expires_at?: string | null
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
          expires_at?: string | null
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
      Invoice: {
        Row: {
          dueDate: string
          id: string
          invoiceNumber: string
          issuedAt: string
          orderId: string
          taxAmount: number
          taxRate: number
          totalWithTax: number
        }
        Insert: {
          dueDate: string
          id: string
          invoiceNumber: string
          issuedAt?: string
          orderId: string
          taxAmount: number
          taxRate?: number
          totalWithTax: number
        }
        Update: {
          dueDate?: string
          id?: string
          invoiceNumber?: string
          issuedAt?: string
          orderId?: string
          taxAmount?: number
          taxRate?: number
          totalWithTax?: number
        }
        Relationships: [
          {
            foreignKeyName: "Invoice_orderId_fkey"
            columns: ["orderId"]
            isOneToOne: false
            referencedRelation: "Order"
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
          archived_at: string | null
          archived_by: string | null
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
          archived_at?: string | null
          archived_by?: string | null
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
          archived_at?: string | null
          archived_by?: string | null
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
          error_code: string | null
          id: string
          lease_id: string | null
          period_start: string
          receipt_id: string
          recipient: string | null
          recipient_hash: string | null
          recipient_masked: string | null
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
          error_code?: string | null
          id?: string
          lease_id?: string | null
          period_start: string
          receipt_id: string
          recipient?: string | null
          recipient_hash?: string | null
          recipient_masked?: string | null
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
          error_code?: string | null
          id?: string
          lease_id?: string | null
          period_start?: string
          receipt_id?: string
          recipient?: string | null
          recipient_hash?: string | null
          recipient_masked?: string | null
          status?: string
          tenant_id?: string
          triggered_by?: string
          user_id?: string | null
        }
        Relationships: []
      }
      Order: {
        Row: {
          contactId: string
          createdAt: string
          id: string
          status: Database["public"]["Enums"]["OrderStatus"]
          totalAmount: number
          updatedAt: string
          userId: string | null
        }
        Insert: {
          contactId: string
          createdAt?: string
          id: string
          status?: Database["public"]["Enums"]["OrderStatus"]
          totalAmount: number
          updatedAt: string
          userId?: string | null
        }
        Update: {
          contactId?: string
          createdAt?: string
          id?: string
          status?: Database["public"]["Enums"]["OrderStatus"]
          totalAmount?: number
          updatedAt?: string
          userId?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "Order_contactId_fkey"
            columns: ["contactId"]
            isOneToOne: false
            referencedRelation: "Contact"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "Order_userId_fkey"
            columns: ["userId"]
            isOneToOne: false
            referencedRelation: "User"
            referencedColumns: ["id"]
          },
        ]
      }
      OrderItem: {
        Row: {
          id: string
          orderId: string
          quantity: number
          total: number
          unitPrice: number
          variantId: string
        }
        Insert: {
          id: string
          orderId: string
          quantity: number
          total: number
          unitPrice: number
          variantId: string
        }
        Update: {
          id?: string
          orderId?: string
          quantity?: number
          total?: number
          unitPrice?: number
          variantId?: string
        }
        Relationships: [
          {
            foreignKeyName: "OrderItem_orderId_fkey"
            columns: ["orderId"]
            isOneToOne: false
            referencedRelation: "Order"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "OrderItem_variantId_fkey"
            columns: ["variantId"]
            isOneToOne: false
            referencedRelation: "ProductVariant"
            referencedColumns: ["id"]
          },
        ]
      }
      Payment: {
        Row: {
          amount: number
          id: string
          method: Database["public"]["Enums"]["PaymentMethod"]
          orderId: string
          paidAt: string
          reference: string | null
        }
        Insert: {
          amount: number
          id: string
          method: Database["public"]["Enums"]["PaymentMethod"]
          orderId: string
          paidAt?: string
          reference?: string | null
        }
        Update: {
          amount?: number
          id?: string
          method?: Database["public"]["Enums"]["PaymentMethod"]
          orderId?: string
          paidAt?: string
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "Payment_orderId_fkey"
            columns: ["orderId"]
            isOneToOne: false
            referencedRelation: "Order"
            referencedColumns: ["id"]
          },
        ]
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
          voided_at: string | null
          voided_by: string | null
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
          voided_at?: string | null
          voided_by?: string | null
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
          voided_at?: string | null
          voided_by?: string | null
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
      Product: {
        Row: {
          createdAt: string
          description: string | null
          id: string
          name: string
          updatedAt: string
        }
        Insert: {
          createdAt?: string
          description?: string | null
          id: string
          name: string
          updatedAt: string
        }
        Update: {
          createdAt?: string
          description?: string | null
          id?: string
          name?: string
          updatedAt?: string
        }
        Relationships: []
      }
      ProductionBatch: {
        Row: {
          createdAt: string
          date: string
          expirationDate: string | null
          id: string
          quantity: number
          updatedAt: string
          variantId: string
        }
        Insert: {
          createdAt?: string
          date?: string
          expirationDate?: string | null
          id: string
          quantity: number
          updatedAt: string
          variantId: string
        }
        Update: {
          createdAt?: string
          date?: string
          expirationDate?: string | null
          id?: string
          quantity?: number
          updatedAt?: string
          variantId?: string
        }
        Relationships: [
          {
            foreignKeyName: "ProductionBatch_variantId_fkey"
            columns: ["variantId"]
            isOneToOne: false
            referencedRelation: "ProductVariant"
            referencedColumns: ["id"]
          },
        ]
      }
      ProductVariant: {
        Row: {
          createdAt: string
          format: Database["public"]["Enums"]["ProductFormat"]
          id: string
          price: number
          priceVip: number | null
          priceWholesale: number | null
          productId: string
          updatedAt: string
        }
        Insert: {
          createdAt?: string
          format: Database["public"]["Enums"]["ProductFormat"]
          id: string
          price?: number
          priceVip?: number | null
          priceWholesale?: number | null
          productId: string
          updatedAt: string
        }
        Update: {
          createdAt?: string
          format?: Database["public"]["Enums"]["ProductFormat"]
          id?: string
          price?: number
          priceVip?: number | null
          priceWholesale?: number | null
          productId?: string
          updatedAt?: string
        }
        Relationships: [
          {
            foreignKeyName: "ProductVariant_productId_fkey"
            columns: ["productId"]
            isOneToOne: false
            referencedRelation: "Product"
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
          cancelled_at: string | null
          cancelled_by: string | null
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
          cancelled_at?: string | null
          cancelled_by?: string | null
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
          cancelled_at?: string | null
          cancelled_by?: string | null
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
      Recipe: {
        Row: {
          createdAt: string
          id: string
          updatedAt: string
          variantId: string
          yield: number
        }
        Insert: {
          createdAt?: string
          id: string
          updatedAt: string
          variantId: string
          yield: number
        }
        Update: {
          createdAt?: string
          id?: string
          updatedAt?: string
          variantId?: string
          yield?: number
        }
        Relationships: [
          {
            foreignKeyName: "Recipe_variantId_fkey"
            columns: ["variantId"]
            isOneToOne: false
            referencedRelation: "ProductVariant"
            referencedColumns: ["id"]
          },
        ]
      }
      RecipeItem: {
        Row: {
          id: string
          ingredientId: string
          quantity: number
          recipeId: string
        }
        Insert: {
          id: string
          ingredientId: string
          quantity: number
          recipeId: string
        }
        Update: {
          id?: string
          ingredientId?: string
          quantity?: number
          recipeId?: string
        }
        Relationships: [
          {
            foreignKeyName: "RecipeItem_ingredientId_fkey"
            columns: ["ingredientId"]
            isOneToOne: false
            referencedRelation: "Ingredient"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "RecipeItem_recipeId_fkey"
            columns: ["recipeId"]
            isOneToOne: false
            referencedRelation: "Recipe"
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
          error_code: string | null
          id: string
          lease_id: string | null
          level: number
          message: string | null
          message_hash: string | null
          period_start: string
          receipt_id: string | null
          recipient: string | null
          recipient_hash: string | null
          recipient_masked: string | null
          remaining_amount: number | null
          status: string
          subject: string | null
          subject_hash: string | null
          template_key: string | null
          tenant_id: string
          triggered_by: string
        }
        Insert: {
          channel: string
          created_at?: string
          currency?: string | null
          entity_id: string
          error?: string | null
          error_code?: string | null
          id?: string
          lease_id?: string | null
          level: number
          message?: string | null
          message_hash?: string | null
          period_start: string
          receipt_id?: string | null
          recipient?: string | null
          recipient_hash?: string | null
          recipient_masked?: string | null
          remaining_amount?: number | null
          status?: string
          subject?: string | null
          subject_hash?: string | null
          template_key?: string | null
          tenant_id: string
          triggered_by?: string
        }
        Update: {
          channel?: string
          created_at?: string
          currency?: string | null
          entity_id?: string
          error?: string | null
          error_code?: string | null
          id?: string
          lease_id?: string | null
          level?: number
          message?: string | null
          message_hash?: string | null
          period_start?: string
          receipt_id?: string | null
          recipient?: string | null
          recipient_hash?: string | null
          recipient_masked?: string | null
          remaining_amount?: number | null
          status?: string
          subject?: string | null
          subject_hash?: string | null
          template_key?: string | null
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
          voided_at: string | null
          voided_by: string | null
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
          voided_at?: string | null
          voided_by?: string | null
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
          voided_at?: string | null
          voided_by?: string | null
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
          archived_at: string | null
          archived_by: string | null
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
          archived_at?: string | null
          archived_by?: string | null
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
          archived_at?: string | null
          archived_by?: string | null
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
      StockMovement: {
        Row: {
          createdAt: string
          id: string
          ingredientId: string | null
          quantity: number
          reason: string | null
          type: string
        }
        Insert: {
          createdAt?: string
          id: string
          ingredientId?: string | null
          quantity: number
          reason?: string | null
          type: string
        }
        Update: {
          createdAt?: string
          id?: string
          ingredientId?: string | null
          quantity?: number
          reason?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "StockMovement_ingredientId_fkey"
            columns: ["ingredientId"]
            isOneToOne: false
            referencedRelation: "Ingredient"
            referencedColumns: ["id"]
          },
        ]
      }
      Task: {
        Row: {
          assigneeId: string | null
          createdAt: string
          description: string | null
          dueDate: string | null
          id: string
          label: string
          priority: string
          status: string
          title: string
          updatedAt: string
          userId: string
        }
        Insert: {
          assigneeId?: string | null
          createdAt?: string
          description?: string | null
          dueDate?: string | null
          id: string
          label?: string
          priority?: string
          status?: string
          title: string
          updatedAt: string
          userId: string
        }
        Update: {
          assigneeId?: string | null
          createdAt?: string
          description?: string | null
          dueDate?: string | null
          id?: string
          label?: string
          priority?: string
          status?: string
          title?: string
          updatedAt?: string
          userId?: string
        }
        Relationships: [
          {
            foreignKeyName: "Task_assigneeId_fkey"
            columns: ["assigneeId"]
            isOneToOne: false
            referencedRelation: "User"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "Task_userId_fkey"
            columns: ["userId"]
            isOneToOne: false
            referencedRelation: "User"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          archived_at: string | null
          archived_by: string | null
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
          archived_at?: string | null
          archived_by?: string | null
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
          archived_at?: string | null
          archived_by?: string | null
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
      User: {
        Row: {
          createdAt: string
          email: string
          id: string
          inviteToken: string | null
          inviteTokenExpiry: string | null
          isActive: boolean
          jobTitle: Database["public"]["Enums"]["JobTitle"] | null
          mustChangePassword: boolean
          name: string | null
          password: string
          phone: string | null
          role: Database["public"]["Enums"]["Role"]
          updatedAt: string
        }
        Insert: {
          createdAt?: string
          email: string
          id: string
          inviteToken?: string | null
          inviteTokenExpiry?: string | null
          isActive?: boolean
          jobTitle?: Database["public"]["Enums"]["JobTitle"] | null
          mustChangePassword?: boolean
          name?: string | null
          password: string
          phone?: string | null
          role?: Database["public"]["Enums"]["Role"]
          updatedAt: string
        }
        Update: {
          createdAt?: string
          email?: string
          id?: string
          inviteToken?: string | null
          inviteTokenExpiry?: string | null
          isActive?: boolean
          jobTitle?: Database["public"]["Enums"]["JobTitle"] | null
          mustChangePassword?: boolean
          name?: string | null
          password?: string
          phone?: string | null
          role?: Database["public"]["Enums"]["Role"]
          updatedAt?: string
        }
        Relationships: []
      }
      user_plans: {
        Row: {
          created_at: string
          plan: string
          trial_end: string | null
          trial_started_at: string | null
          trial_used_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          plan?: string
          trial_end?: string | null
          trial_started_at?: string | null
          trial_used_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          plan?: string
          trial_end?: string | null
          trial_started_at?: string | null
          trial_used_at?: string | null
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
      increment_edge_function_usage: {
        Args: {
          _daily_limit: number
          _entity_id: string
          _function_name: string
          _increment: number
        }
        Returns: boolean
      }
      is_entity_member: {
        Args: { _entity: string; _user: string }
        Returns: boolean
      }
      receipt_paid_amount: { Args: { _receipt: string }; Returns: number }
      receipt_paid_rent_amount: { Args: { _receipt: string }; Returns: number }
      release_edge_function_lock: {
        Args: { _lock_key: string }
        Returns: boolean
      }
      remove_entity_member: {
        Args: { _entity: string; _member_user: string }
        Returns: Json
      }
      shares_entity_with: { Args: { _a: string; _b: string }; Returns: boolean }
      start_trial: { Args: { _days?: number }; Returns: Json }
      tenant_reliability_score: { Args: { _tenant: string }; Returns: number }
      try_edge_function_lock: { Args: { _lock_key: string }; Returns: boolean }
      update_entity_member_role: {
        Args: {
          _entity: string
          _member_user: string
          _new_role: Database["public"]["Enums"]["app_role"]
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "owner" | "manager" | "accountant" | "viewer"
      ContactType: "CLIENT" | "PROSPECT" | "SUPPLIER" | "DIRECTORY"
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
      JobTitle:
        | "GERANT"
        | "RESP_COMMERCIAL"
        | "RESP_PROD_QUALITE"
        | "DECOUPE_PATE"
        | "CUISSON"
        | "CONDITIONNEMENT"
      lease_frequency: "monthly" | "weekly" | "nightly"
      lease_status: "active" | "ended" | "archived"
      OrderStatus:
        | "PREPARED"
        | "IN_PROGRESS"
        | "DELIVERED"
        | "CANCELLED"
        | "PAID"
      payment_category:
        | "rent"
        | "deposit"
        | "fees"
        | "seasonal"
        | "other"
        | "aid"
      PaymentMethod: "CASH" | "MOBILE_MONEY" | "TRANSFER"
      PriceTier: "STANDARD" | "WHOLESALE" | "VIP"
      ProductFormat: "PETIT" | "GRAND"
      property_status: "occupied" | "vacant" | "seasonal" | "archived"
      property_type: "apartment" | "house" | "room" | "commercial"
      receipt_status: "draft" | "sent" | "paid"
      receipt_type: "notice" | "receipt"
      Role: "ADMIN" | "USER"
      Unit: "KG" | "LITER" | "UNIT" | "PACK"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: ["owner", "manager", "accountant", "viewer"],
      ContactType: ["CLIENT", "PROSPECT", "SUPPLIER", "DIRECTORY"],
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
      JobTitle: [
        "GERANT",
        "RESP_COMMERCIAL",
        "RESP_PROD_QUALITE",
        "DECOUPE_PATE",
        "CUISSON",
        "CONDITIONNEMENT",
      ],
      lease_frequency: ["monthly", "weekly", "nightly"],
      lease_status: ["active", "ended", "archived"],
      OrderStatus: [
        "PREPARED",
        "IN_PROGRESS",
        "DELIVERED",
        "CANCELLED",
        "PAID",
      ],
      payment_category: ["rent", "deposit", "fees", "seasonal", "other", "aid"],
      PaymentMethod: ["CASH", "MOBILE_MONEY", "TRANSFER"],
      PriceTier: ["STANDARD", "WHOLESALE", "VIP"],
      ProductFormat: ["PETIT", "GRAND"],
      property_status: ["occupied", "vacant", "seasonal", "archived"],
      property_type: ["apartment", "house", "room", "commercial"],
      receipt_status: ["draft", "sent", "paid"],
      receipt_type: ["notice", "receipt"],
      Role: ["ADMIN", "USER"],
      Unit: ["KG", "LITER", "UNIT", "PACK"],
    },
  },
} as const

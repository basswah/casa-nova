/* Generated from the isolated migration schema. See supabase/SECURITY.md. */
export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

export interface Database {
  public: {
    Tables: {
      returns: {
        Row: {
          id: string;
          so_id: string;
          product_id: string;
          quantity: number;
          unit_price_usd: number;
          unit_price_syp: number;
          reason: string;
          created_at: string | null;
          sales_order_item_id: string | null;
          refund_usd: number | null;
          refund_syp: number | null;
        };
        Insert: {
          id?: string;
          so_id: string;
          product_id: string;
          quantity: number;
          unit_price_usd?: number;
          unit_price_syp?: number;
          reason?: string;
          created_at?: string | null;
          sales_order_item_id?: string | null;
          refund_usd?: number | null;
          refund_syp?: number | null;
        };
        Update: {
          id?: string;
          so_id?: string;
          product_id?: string;
          quantity?: number;
          unit_price_usd?: number;
          unit_price_syp?: number;
          reason?: string;
          created_at?: string | null;
          sales_order_item_id?: string | null;
          refund_usd?: number | null;
          refund_syp?: number | null;
        };
        Relationships: [
          { foreignKeyName: "returns_product_id_fkey"; columns: ["product_id"]; referencedRelation: "products"; referencedColumns: ["id"] },
          { foreignKeyName: "returns_sales_order_item_id_fkey"; columns: ["sales_order_item_id"]; referencedRelation: "sales_order_items"; referencedColumns: ["id"] },
          { foreignKeyName: "returns_so_id_fkey"; columns: ["so_id"]; referencedRelation: "sales_orders"; referencedColumns: ["id"] },
        ];
      };
      products: {
        Row: {
          id: string;
          name: string;
          sku: string | null;
          category_id: string | null;
          price_usd: number;
          price_syp: number;
          cost_usd: number;
          cost_syp: number;
          quantity: number;
          created_at: string | null;
          updated_at: string | null;
          is_consignment: boolean;
          supplier_id: string | null;
          image_url: string | null;
          archived_at: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          sku?: string | null;
          category_id?: string | null;
          price_usd?: number;
          price_syp?: number;
          cost_usd?: number;
          cost_syp?: number;
          quantity?: number;
          created_at?: string | null;
          updated_at?: string | null;
          is_consignment?: boolean;
          supplier_id?: string | null;
          image_url?: string | null;
          archived_at?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          sku?: string | null;
          category_id?: string | null;
          price_usd?: number;
          price_syp?: number;
          cost_usd?: number;
          cost_syp?: number;
          quantity?: number;
          created_at?: string | null;
          updated_at?: string | null;
          is_consignment?: boolean;
          supplier_id?: string | null;
          image_url?: string | null;
          archived_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "products_category_id_fkey"; columns: ["category_id"]; referencedRelation: "categories"; referencedColumns: ["id"] },
          { foreignKeyName: "products_supplier_id_fkey"; columns: ["supplier_id"]; referencedRelation: "suppliers"; referencedColumns: ["id"] },
        ];
      };
      profiles: {
        Row: {
          id: string;
          email: string | null;
          display_name: string | null;
          role: string;
          is_active: boolean;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id: string;
          email?: string | null;
          display_name?: string | null;
          role?: string;
          is_active?: boolean;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          id?: string;
          email?: string | null;
          display_name?: string | null;
          role?: string;
          is_active?: boolean;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "profiles_id_fkey"; columns: ["id"]; referencedRelation: "users"; referencedColumns: ["id"] },
        ];
      };
      settings: {
        Row: {
          id: string;
          key: string;
          value: string;
          updated_at: string | null;
        };
        Insert: {
          id?: string;
          key: string;
          value: string;
          updated_at?: string | null;
        };
        Update: {
          id?: string;
          key?: string;
          value?: string;
          updated_at?: string | null;
        };
        Relationships: [
        ];
      };
      suppliers: {
        Row: {
          id: string;
          name: string;
          contact_info: string | null;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          contact_info?: string | null;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          contact_info?: string | null;
          created_at?: string | null;
        };
        Relationships: [
        ];
      };
      categories: {
        Row: {
          id: string;
          name: string;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          created_at?: string | null;
        };
        Relationships: [
        ];
      };
      sales_orders: {
        Row: {
          id: string;
          order_date: string;
          total_usd: number;
          total_syp: number;
          payment_method: string;
          status: string;
          created_at: string | null;
          created_by: string | null;
          business_date: string;
          invoice_number: number;
        };
        Insert: {
          id?: string;
          order_date?: string;
          total_usd?: number;
          total_syp?: number;
          payment_method?: string;
          status?: string;
          created_at?: string | null;
          created_by?: string | null;
          business_date: string;
          invoice_number?: number;
        };
        Update: {
          id?: string;
          order_date?: string;
          total_usd?: number;
          total_syp?: number;
          payment_method?: string;
          status?: string;
          created_at?: string | null;
          created_by?: string | null;
          business_date?: string;
          invoice_number?: number;
        };
        Relationships: [
          { foreignKeyName: "sales_orders_created_by_fkey"; columns: ["created_by"]; referencedRelation: "users"; referencedColumns: ["id"] },
        ];
      };
      purchase_needs: {
        Row: {
          id: string;
          name: string;
          quantity: number;
          notes: string | null;
          status: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          quantity?: number;
          notes?: string | null;
          status?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          quantity?: number;
          notes?: string | null;
          status?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "purchase_needs_created_by_fkey"; columns: ["created_by"]; referencedRelation: "users"; referencedColumns: ["id"] },
        ];
      };
      purchase_orders: {
        Row: {
          id: string;
          supplier_id: string | null;
          order_date: string;
          total_usd: number;
          total_syp: number;
          status: string;
          created_at: string | null;
          created_by: string | null;
        };
        Insert: {
          id?: string;
          supplier_id?: string | null;
          order_date?: string;
          total_usd?: number;
          total_syp?: number;
          status?: string;
          created_at?: string | null;
          created_by?: string | null;
        };
        Update: {
          id?: string;
          supplier_id?: string | null;
          order_date?: string;
          total_usd?: number;
          total_syp?: number;
          status?: string;
          created_at?: string | null;
          created_by?: string | null;
        };
        Relationships: [
          { foreignKeyName: "purchase_orders_created_by_fkey"; columns: ["created_by"]; referencedRelation: "users"; referencedColumns: ["id"] },
          { foreignKeyName: "purchase_orders_supplier_id_fkey"; columns: ["supplier_id"]; referencedRelation: "suppliers"; referencedColumns: ["id"] },
        ];
      };
      purchase_returns: {
        Row: {
          id: string;
          product_id: string | null;
          po_id: string | null;
          quantity: number;
          unit_price_usd: number;
          unit_price_syp: number;
          reason: string | null;
          created_by: string | null;
          created_at: string;
          voided_at: string | null;
          voided_by: string | null;
          purchase_order_item_id: string | null;
        };
        Insert: {
          id?: string;
          product_id?: string | null;
          po_id?: string | null;
          quantity: number;
          unit_price_usd?: number;
          unit_price_syp?: number;
          reason?: string | null;
          created_by?: string | null;
          created_at?: string;
          voided_at?: string | null;
          voided_by?: string | null;
          purchase_order_item_id?: string | null;
        };
        Update: {
          id?: string;
          product_id?: string | null;
          po_id?: string | null;
          quantity?: number;
          unit_price_usd?: number;
          unit_price_syp?: number;
          reason?: string | null;
          created_by?: string | null;
          created_at?: string;
          voided_at?: string | null;
          voided_by?: string | null;
          purchase_order_item_id?: string | null;
        };
        Relationships: [
          { foreignKeyName: "purchase_returns_created_by_fkey"; columns: ["created_by"]; referencedRelation: "users"; referencedColumns: ["id"] },
          { foreignKeyName: "purchase_returns_po_id_fkey"; columns: ["po_id"]; referencedRelation: "purchase_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "purchase_returns_product_id_fkey"; columns: ["product_id"]; referencedRelation: "products"; referencedColumns: ["id"] },
          { foreignKeyName: "purchase_returns_purchase_order_item_id_fkey"; columns: ["purchase_order_item_id"]; referencedRelation: "purchase_order_items"; referencedColumns: ["id"] },
          { foreignKeyName: "purchase_returns_voided_by_fkey"; columns: ["voided_by"]; referencedRelation: "users"; referencedColumns: ["id"] },
        ];
      };
      sales_order_items: {
        Row: {
          id: string;
          so_id: string | null;
          product_id: string | null;
          quantity: number;
          unit_price_usd: number;
          unit_price_syp: number;
          created_at: string | null;
          is_settled: boolean;
          settled_at: string | null;
          settled_by: string | null;
          line_total_usd: number | null;
          line_total_syp: number | null;
          product_name_snapshot: string | null;
          product_sku_snapshot: string | null;
          unit_cost_usd_snapshot: number | null;
          unit_cost_syp_snapshot: number | null;
          supplier_id_snapshot: string | null;
          supplier_name_snapshot: string | null;
          is_consignment_snapshot: boolean | null;
          snapshot_source: string;
        };
        Insert: {
          id?: string;
          so_id?: string | null;
          product_id?: string | null;
          quantity: number;
          unit_price_usd?: number;
          unit_price_syp?: number;
          created_at?: string | null;
          is_settled?: boolean;
          settled_at?: string | null;
          settled_by?: string | null;
          line_total_usd?: never;
          line_total_syp?: never;
          product_name_snapshot?: string | null;
          product_sku_snapshot?: string | null;
          unit_cost_usd_snapshot?: number | null;
          unit_cost_syp_snapshot?: number | null;
          supplier_id_snapshot?: string | null;
          supplier_name_snapshot?: string | null;
          is_consignment_snapshot?: boolean | null;
          snapshot_source?: string;
        };
        Update: {
          id?: string;
          so_id?: string | null;
          product_id?: string | null;
          quantity?: number;
          unit_price_usd?: number;
          unit_price_syp?: number;
          created_at?: string | null;
          is_settled?: boolean;
          settled_at?: string | null;
          settled_by?: string | null;
          line_total_usd?: never;
          line_total_syp?: never;
          product_name_snapshot?: string | null;
          product_sku_snapshot?: string | null;
          unit_cost_usd_snapshot?: number | null;
          unit_cost_syp_snapshot?: number | null;
          supplier_id_snapshot?: string | null;
          supplier_name_snapshot?: string | null;
          is_consignment_snapshot?: boolean | null;
          snapshot_source?: string;
        };
        Relationships: [
          { foreignKeyName: "sales_order_items_product_id_fkey"; columns: ["product_id"]; referencedRelation: "products"; referencedColumns: ["id"] },
          { foreignKeyName: "sales_order_items_settled_by_fkey"; columns: ["settled_by"]; referencedRelation: "users"; referencedColumns: ["id"] },
          { foreignKeyName: "sales_order_items_so_id_fkey"; columns: ["so_id"]; referencedRelation: "sales_orders"; referencedColumns: ["id"] },
        ];
      };
      business_operations: {
        Row: {
          operation_id: string;
          operation_type: string;
          actor_id: string;
          payload: Json;
          result: Json;
          created_at: string;
        };
        Insert: {
          operation_id: string;
          operation_type: string;
          actor_id: string;
          payload: Json;
          result: Json;
          created_at?: string;
        };
        Update: {
          operation_id?: string;
          operation_type?: string;
          actor_id?: string;
          payload?: Json;
          result?: Json;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "business_operations_actor_id_fkey"; columns: ["actor_id"]; referencedRelation: "users"; referencedColumns: ["id"] },
        ];
      };
      inventory_movements: {
        Row: {
          id: string;
          product_id: string;
          quantity_delta: number;
          reason: string;
          created_by: string;
          created_at: string;
          operation_id: string | null;
          result_quantity: number | null;
          source_type: string | null;
          source_id: string | null;
          source_line_id: string | null;
        };
        Insert: {
          id?: string;
          product_id: string;
          quantity_delta: number;
          reason: string;
          created_by: string;
          created_at?: string;
          operation_id?: string | null;
          result_quantity?: number | null;
          source_type?: string | null;
          source_id?: string | null;
          source_line_id?: string | null;
        };
        Update: {
          id?: string;
          product_id?: string;
          quantity_delta?: number;
          reason?: string;
          created_by?: string;
          created_at?: string;
          operation_id?: string | null;
          result_quantity?: number | null;
          source_type?: string | null;
          source_id?: string | null;
          source_line_id?: string | null;
        };
        Relationships: [
          { foreignKeyName: "inventory_movements_created_by_fkey"; columns: ["created_by"]; referencedRelation: "users"; referencedColumns: ["id"] },
          { foreignKeyName: "inventory_movements_product_id_fkey"; columns: ["product_id"]; referencedRelation: "products"; referencedColumns: ["id"] },
        ];
      };
      account_access_audit: {
        Row: {
          id: string;
          actor_id: string;
          target_id: string;
          previous_role: string | null;
          new_role: string;
          previous_active: boolean | null;
          new_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          actor_id: string;
          target_id: string;
          previous_role?: string | null;
          new_role: string;
          previous_active?: boolean | null;
          new_active: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          actor_id?: string;
          target_id?: string;
          previous_role?: string | null;
          new_role?: string;
          previous_active?: boolean | null;
          new_active?: boolean;
          created_at?: string;
        };
        Relationships: [
        ];
      };
      purchase_order_items: {
        Row: {
          id: string;
          po_id: string | null;
          product_id: string | null;
          product_name_snapshot: string | null;
          quantity: number;
          unit_price_usd: number;
          unit_price_syp: number;
          line_total_usd: number | null;
          line_total_syp: number | null;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          po_id?: string | null;
          product_id?: string | null;
          product_name_snapshot?: string | null;
          quantity: number;
          unit_price_usd?: number;
          unit_price_syp?: number;
          line_total_usd?: never;
          line_total_syp?: never;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          po_id?: string | null;
          product_id?: string | null;
          product_name_snapshot?: string | null;
          quantity?: number;
          unit_price_usd?: number;
          unit_price_syp?: number;
          line_total_usd?: never;
          line_total_syp?: never;
          created_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "purchase_order_items_po_id_fkey"; columns: ["po_id"]; referencedRelation: "purchase_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "purchase_order_items_product_id_fkey"; columns: ["product_id"]; referencedRelation: "products"; referencedColumns: ["id"] },
        ];
      };
      admin_account_creations: {
        Row: {
          operation_id: string;
          actor_id: string;
          email: string;
          display_name: string;
          role: string;
          auth_user_id: string | null;
          state: string;
          created_at: string;
        };
        Insert: {
          operation_id: string;
          actor_id: string;
          email: string;
          display_name: string;
          role: string;
          auth_user_id?: string | null;
          state?: string;
          created_at?: string;
        };
        Update: {
          operation_id?: string;
          actor_id?: string;
          email?: string;
          display_name?: string;
          role?: string;
          auth_user_id?: string | null;
          state?: string;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "admin_account_creations_actor_id_fkey"; columns: ["actor_id"]; referencedRelation: "users"; referencedColumns: ["id"] },
        ];
      };
      consignment_settlements: {
        Row: {
          id: string;
          supplier_id: string | null;
          supplier_name_snapshot: string;
          total_cost_usd: number | null;
          total_cost_syp: number | null;
          status: string;
          has_legacy_cost: boolean;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          supplier_id?: string | null;
          supplier_name_snapshot: string;
          total_cost_usd?: number | null;
          total_cost_syp?: number | null;
          status: string;
          has_legacy_cost?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          supplier_id?: string | null;
          supplier_name_snapshot?: string;
          total_cost_usd?: number | null;
          total_cost_syp?: number | null;
          status?: string;
          has_legacy_cost?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "consignment_settlements_created_by_fkey"; columns: ["created_by"]; referencedRelation: "users"; referencedColumns: ["id"] },
          { foreignKeyName: "consignment_settlements_supplier_id_fkey"; columns: ["supplier_id"]; referencedRelation: "suppliers"; referencedColumns: ["id"] },
        ];
      };
      admin_user_update_failures: {
        Row: {
          id: string;
          actor_id: string;
          target_id: string;
          auth_fields: string[];
          profile_fields: string[];
          failed_stage: string;
          failure_code: string;
          created_at: string;
          resolved_at: string | null;
          resolved_by: string | null;
        };
        Insert: {
          id?: string;
          actor_id: string;
          target_id: string;
          auth_fields: string[];
          profile_fields: string[];
          failed_stage: string;
          failure_code: string;
          created_at?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
        };
        Update: {
          id?: string;
          actor_id?: string;
          target_id?: string;
          auth_fields?: string[];
          profile_fields?: string[];
          failed_stage?: string;
          failure_code?: string;
          created_at?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
        };
        Relationships: [
        ];
      };
      consignment_settlement_items: {
        Row: {
          id: string;
          settlement_id: string;
          sales_order_item_id: string | null;
          product_name_snapshot: string;
          supplier_id_snapshot: string | null;
          quantity: number;
          unit_cost_usd_snapshot: number | null;
          unit_cost_syp_snapshot: number | null;
          line_total_usd: number | null;
          line_total_syp: number | null;
          source: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          settlement_id: string;
          sales_order_item_id?: string | null;
          product_name_snapshot: string;
          supplier_id_snapshot?: string | null;
          quantity: number;
          unit_cost_usd_snapshot?: number | null;
          unit_cost_syp_snapshot?: number | null;
          line_total_usd?: number | null;
          line_total_syp?: number | null;
          source: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          settlement_id?: string;
          sales_order_item_id?: string | null;
          product_name_snapshot?: string;
          supplier_id_snapshot?: string | null;
          quantity?: number;
          unit_cost_usd_snapshot?: number | null;
          unit_cost_syp_snapshot?: number | null;
          line_total_usd?: number | null;
          line_total_syp?: number | null;
          source?: string;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "consignment_settlement_items_sales_order_item_id_fkey"; columns: ["sales_order_item_id"]; referencedRelation: "sales_order_items"; referencedColumns: ["id"] },
          { foreignKeyName: "consignment_settlement_items_settlement_id_fkey"; columns: ["settlement_id"]; referencedRelation: "consignment_settlements"; referencedColumns: ["id"] },
        ];
      };
      consignment_settlement_adjustments: {
        Row: {
          id: string;
          settlement_id: string | null;
          sales_order_item_id: string | null;
          return_id: string | null;
          supplier_id: string | null;
          supplier_name_snapshot: string | null;
          product_name_snapshot: string;
          quantity_delta: number;
          unit_cost_usd_snapshot: number | null;
          unit_cost_syp_snapshot: number | null;
          amount_usd: number | null;
          amount_syp: number | null;
          source: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          settlement_id?: string | null;
          sales_order_item_id?: string | null;
          return_id?: string | null;
          supplier_id?: string | null;
          supplier_name_snapshot?: string | null;
          product_name_snapshot: string;
          quantity_delta: number;
          unit_cost_usd_snapshot?: number | null;
          unit_cost_syp_snapshot?: number | null;
          amount_usd?: number | null;
          amount_syp?: number | null;
          source: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          settlement_id?: string | null;
          sales_order_item_id?: string | null;
          return_id?: string | null;
          supplier_id?: string | null;
          supplier_name_snapshot?: string | null;
          product_name_snapshot?: string;
          quantity_delta?: number;
          unit_cost_usd_snapshot?: number | null;
          unit_cost_syp_snapshot?: number | null;
          amount_usd?: number | null;
          amount_syp?: number | null;
          source?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "consignment_settlement_adjustments_created_by_fkey"; columns: ["created_by"]; referencedRelation: "users"; referencedColumns: ["id"] },
          { foreignKeyName: "consignment_settlement_adjustments_return_id_fkey"; columns: ["return_id"]; referencedRelation: "returns"; referencedColumns: ["id"] },
          { foreignKeyName: "consignment_settlement_adjustments_sales_order_item_id_fkey"; columns: ["sales_order_item_id"]; referencedRelation: "sales_order_items"; referencedColumns: ["id"] },
          { foreignKeyName: "consignment_settlement_adjustments_settlement_id_fkey"; columns: ["settlement_id"]; referencedRelation: "consignment_settlements"; referencedColumns: ["id"] },
          { foreignKeyName: "consignment_settlement_adjustments_supplier_id_fkey"; columns: ["supplier_id"]; referencedRelation: "suppliers"; referencedColumns: ["id"] },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      adjust_stock: { Args: { p_operation_id: string; p_product_id: string; p_delta: number; p_reason: string }; Returns: Json; };
      cancel_pending_purchase_order: { Args: { p_operation_id: string; p_order_id: string }; Returns: Json; };
      complete_sale_v2: { Args: { p_operation_id: string; p_items: Json; p_payment_method?: string }; Returns: Json; };
      complete_sale_v3: { Args: { p_operation_id: string; p_items: Json; p_discount: number; p_payment_method?: string }; Returns: Json; };
      create_consignment_settlement: { Args: { p_operation_id: string; p_supplier_id: string; p_sales_item_ids: string[] }; Returns: Json; };
      create_linked_purchase_return: { Args: { p_operation_id: string; p_return: Json }; Returns: Json; };
      create_purchase_invoice_v2: { Args: { p_operation_id: string; p_order: Json; p_items: Json }; Returns: Json; };
      create_return_v2: { Args: { p_operation_id: string; p_so_id: string; p_reason: string; p_items: Json }; Returns: Json; };
      create_reviewed_consignment_settlement: { Args: { p_operation_id: string; p_supplier_id: string; p_sales_item_ids: string[]; p_adjustment_ids: string[]; p_expected_usd: number; p_expected_syp: number }; Returns: Json; };
      get_available_report_months: { Args: Record<PropertyKey, never>; Returns: Json; };
      get_consignment_sale_items_page: { Args: { p_cursor_created_at: string | null; p_cursor_id: string | null; p_limit: number }; Returns: Database["public"]["Tables"]["sales_order_items"]["Row"][]; };
      get_operation_status: { Args: { p_operation_id: string } | { p_operation_id: string; p_operation_type: string }; Returns: Json; };
      get_sales_orders_page: { Args: { p_cursor_date?: string | null; p_cursor_id?: string | null; p_page_size?: number }; Returns: Json; };
      get_sales_report: { Args: { p_start_date: string; p_end_date: string; p_top_limit?: number }; Returns: Json; };
      has_app_role: { Args: { p_roles: string[] }; Returns: boolean; };
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean; };
      manager_product_data: { Args: { p_product_ids?: string[] | null }; Returns: Json[]; };
      save_settings_v2: { Args: { p_operation_id: string; p_values: Json; p_expected: Json }; Returns: Json; };
      void_purchase_return: { Args: { p_operation_id: string; p_return_id: string }; Returns: Json; };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

import { useEffect, useState } from "react";
import { useEntity } from "@/contexts/EntityContext";
import { supabase } from "@/integrations/supabase/client";
import { computeActionItems, applyStatuses } from "@/lib/action-center";
import type { Tables } from "@/integrations/supabase/types";

/** Lightweight hook returning the current count of open action items for the active entity. */
export function useAlertCount() {
  const { currentEntity } = useEntity();
  const [count, setCount] = useState(0);
  const [unseen, setUnseen] = useState(0);

  type LeaseRow = Pick<
    Tables<"leases">,
    | "id"
    | "tenant_id"
    | "property_id"
    | "rent"
    | "charges"
    | "start_date"
    | "end_date"
    | "status"
    | "due_day"
  >;
  type PaymentRow = Pick<
    Tables<"payments">,
    | "id"
    | "amount"
    | "paid_on"
    | "category"
    | "property_id"
    | "tenant_id"
    | "lease_id"
    | "receipt_id"
  >;
  type ExpenseRow = Pick<Tables<"expenses">, "amount" | "spent_on" | "property_id">;
  type TenantRow = Pick<Tables<"tenants">, "id" | "full_name" | "email" | "phone">;
  type PropertyRow = Pick<
    Tables<"properties">,
    "id" | "name" | "rent" | "charges" | "currency" | "status" | "country"
  >;

  useEffect(() => {
    if (!currentEntity) {
      setCount(0); setUnseen(0);
      return;
    }
    let alive = true;
    (async () => {
      const since = new Date();
      since.setMonth(since.getMonth() - 24);
      const sinceStr = since.toISOString().slice(0, 10);
      const [{ data: leases }, { data: payments }, { data: expenses }, { data: tenants }, { data: properties }] = await Promise.all([
        supabase.from("leases").select("id, tenant_id, property_id, rent, charges, start_date, end_date, status, due_day").eq("entity_id", currentEntity.id),
        supabase.from("payments").select("id, amount, paid_on, category, property_id, tenant_id, lease_id, receipt_id").eq("entity_id", currentEntity.id).gte("paid_on", sinceStr),
        supabase.from("expenses").select("amount, spent_on, property_id").eq("entity_id", currentEntity.id).gte("spent_on", sinceStr),
        supabase.from("tenants").select("id, full_name, email, phone").eq("entity_id", currentEntity.id),
        supabase.from("properties").select("id, name, rent, charges, currency, status, country").eq("entity_id", currentEntity.id),
      ]);
      if (!alive) return;
      const computed = computeActionItems({
        leases: (leases ?? []) as LeaseRow[],
        payments: (payments ?? []) as PaymentRow[],
        expenses: (expenses ?? []) as ExpenseRow[],
        tenants: (tenants ?? []) as TenantRow[],
        properties: (properties ?? []) as PropertyRow[],
        entityCountry: currentEntity.country,
        entityCurrency: currentEntity.currency,
      });
      const open = applyStatuses(computed).filter((i) => i.status === "open");
      setCount(open.length);
      setUnseen(open.filter((i) => i.severity === "critical").length);
    })();
    return () => { alive = false; };
  }, [currentEntity]);

  return { count, unseen };
}

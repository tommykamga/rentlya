/**
 * UX RULE — CASH FIRST + PARTIAL PAYMENT
 * Si amount > 0, l'action primaire est toujours Encaisser.
 * L'utilisateur doit pouvoir encaisser tout ou partiellement.
 */
import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Banknote, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, FALLBACK_UI_CURRENCY } from "@/lib/format";
import { useEntity } from "@/contexts/EntityContext";
import type { ActionItem } from "@/lib/action-center";
import type { currency_code } from "@/types/db";
import { track } from "@/lib/analytics/track";
import { toAmountBucket } from "@/lib/analytics/buckets";

type PaymentCategory = "rent";

type CollectPaymentPayload = {
  entity_id: string;
  amount: number;
  currency: currency_code;
  property_id: string | null;
  tenant_id: string | null;
  lease_id: string | null;
  paid_on: string;
  category: PaymentCategory;
  note: string | null;
};

function toNumber(value: string, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: ActionItem | null;
  entityId: string | null;
  onSuccess: (collected: number, isFull: boolean) => void;
};

export default function CollectPaymentSheet({ open, onOpenChange, item, entityId, onSuccess }: Props) {
  const { activeEntity } = useEntity();
  const due = typeof item?.amount === "number" ? item.amount : 0;
  // Cast strict pour supprimer les `any` côté insert, sans modifier la valeur runtime.
  const currency = (item?.currency ?? activeEntity?.currency ?? FALLBACK_UI_CURRENCY) as currency_code;
  const [mode, setMode] = useState<"full" | "partial">("full");
  const [amount, setAmount] = useState<string>(String(due || ""));
  const [date, setDate] = useState<string>(format(new Date(), "yyyy-MM-dd"));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setMode("full");
      setAmount(String(due || ""));
      setDate(format(new Date(), "yyyy-MM-dd"));
    }
  }, [open, due]);

  useEffect(() => {
    if (mode === "full") setAmount(String(due || ""));
  }, [mode, due]);

  if (!item) return null;

  const numAmount = toNumber(amount);
  const invalid = !numAmount || numAmount <= 0 || numAmount > due;

  const submit = async () => {
    if (!entityId) return toast.error("Aucune entité active");
    if (invalid) return toast.error("Montant invalide");
    setSaving(true);
    const payload: CollectPaymentPayload = {
      entity_id: entityId,
      amount: numAmount,
      currency,
      property_id: item.propertyId ?? null,
      tenant_id: item.tenantId ?? null,
      lease_id: item.leaseId ?? null,
      paid_on: date,
      category: "rent",
      note: mode === "partial" ? `Encaissement partiel (sur ${formatCurrency(due, currency)})` : null,
    };
    const { error } = await supabase.from("payments").insert(payload);
    setSaving(false);
    if (error) return toast.error(error.message);
    void track("payment.recorded", {
      payment_source: "collect_sheet",
      payment_category: "rent",
      amount_bucket: toAmountBucket(numAmount),
      currency,
      is_partial: numAmount < due - 0.001,
    });
    const isFull = numAmount >= due - 0.001;
    toast.success(isFull
      ? `Encaissement total : ${formatCurrency(numAmount, currency)}`
      : `Encaissement partiel : ${formatCurrency(numAmount, currency)} — reste ${formatCurrency(due - numAmount, currency)}`);
    onOpenChange(false);
    onSuccess(numAmount, isFull);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-2xl sm:max-w-lg sm:mx-auto">
        <SheetHeader className="text-left">
          <SheetTitle className="flex items-center gap-2">
            <Banknote className="h-5 w-5 text-success" /> Encaisser un paiement
          </SheetTitle>
          <SheetDescription>
            {item.tenantName ?? "Locataire"}{item.propertyName ? ` · ${item.propertyName}` : ""}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <div className="rounded-xl border bg-muted/40 p-3">
            <div className="text-xs text-muted-foreground">Montant dû</div>
            <div className="text-xl font-bold tabular-nums">{formatCurrency(due, currency)}</div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={mode === "full" ? "default" : "outline"}
              className="h-11 rounded-lg"
              onClick={() => setMode("full")}
            >
              Encaisser la totalité
            </Button>
            <Button
              type="button"
              variant={mode === "partial" ? "default" : "outline"}
              className="h-11 rounded-lg"
              onClick={() => setMode("partial")}
            >
              Encaisser partiellement
            </Button>
          </div>

          <div className="space-y-2">
            <Label htmlFor="collect-amount">Montant ({currency})</Label>
            <Input
              id="collect-amount"
              type="number"
              inputMode="decimal"
              min={0}
              max={due}
              step="any"
              value={amount}
              disabled={mode === "full"}
              onChange={(e) => setAmount(e.target.value)}
            />
            {mode === "partial" && (
              <p className="text-xs text-muted-foreground">
                Maximum : {formatCurrency(due, currency)}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="collect-date">Date</Label>
            <Input
              id="collect-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          <div className="text-xs text-muted-foreground">
            Catégorie : <span className="font-medium text-foreground">Loyer</span>
          </div>

          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1 h-11 rounded-lg" onClick={() => onOpenChange(false)} disabled={saving}>
              Annuler
            </Button>
            <Button className="flex-1 h-11 rounded-lg" onClick={submit} disabled={saving || invalid}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Banknote className="mr-2 h-4 w-4" />}
              {mode === "full"
                ? `Encaisser ${formatCurrency(due, currency)}`
                : `Encaisser ${numAmount > 0 ? formatCurrency(numAmount, currency) : "..."}`}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

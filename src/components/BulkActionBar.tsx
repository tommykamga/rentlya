/**
 * UX RULE — BULK FIRST + BULK VISIBILITY
 * Toute action répétitive doit être groupable.
 * Si une sélection est active, les actions doivent être visibles immédiatement,
 * sans masquer la bottom navigation.
 */
import { Banknote, BellRing, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatShortCurrency } from "@/lib/format";

type Props = {
  count: number;
  totalAmount: number;
  currency: string;
  collectableCount: number;
  followUpCount: number;
  busy?: "collect" | "remind" | null;
  onCollect: () => void;
  onRemind: () => void;
  onClear: () => void;
};

export default function BulkActionBar({
  count, totalAmount, currency, collectableCount, followUpCount,
  busy, onCollect, onRemind, onClear,
}: Props) {
  if (count === 0) return null;
  return (
    <div
      className="fixed inset-x-0 z-50 animate-fade-in border-t border-border bg-background px-3 py-3 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.25)] sm:px-6"
      // Au-dessus de la bottom nav (~64px) + safe area iOS
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 64px)" }}
      role="region"
      aria-label="Actions groupées"
    >
      <div className="mx-auto flex max-w-3xl items-center gap-2">
        <Button
          size="icon"
          variant="ghost"
          className="h-9 w-9 flex-shrink-0 rounded-lg"
          onClick={onClear}
          aria-label="Annuler la sélection"
        >
          <X className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold leading-tight">{count} sélectionné{count > 1 ? "s" : ""}</div>
          {totalAmount > 0 && (
            <div className="truncate text-[11px] text-muted-foreground">
              Total : {formatShortCurrency(totalAmount, currency)}
            </div>
          )}
        </div>
        {followUpCount > 0 && (
          <Button
            size="sm"
            variant="outline"
            className="h-9 rounded-lg"
            onClick={onRemind}
            disabled={!!busy}
          >
            {busy === "remind"
              ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
              : <BellRing className="mr-1 h-3.5 w-3.5" />}
            Relancer ({followUpCount})
          </Button>
        )}
        {collectableCount > 0 && (
          <Button
            size="sm"
            className="h-9 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
            onClick={onCollect}
            disabled={!!busy}
          >
            {busy === "collect"
              ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
              : <Banknote className="mr-1 h-3.5 w-3.5" />}
            Encaisser ({collectableCount})
          </Button>
        )}
      </div>
    </div>
  );
}

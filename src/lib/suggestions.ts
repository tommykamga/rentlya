/**
 * UX RULE — SMART BUT SIMPLE
 * Une suggestion doit être immédiatement compréhensible et actionnable.
 *
 * Pure UI layer: rule-based suggestions derived from the items already
 * computed by the action engine. NO change to ledgerEngine, no AI call.
 */
import type { ActionItem, ActionStatus } from "@/lib/action-center";

export type SuggestionType = "late_pattern" | "high_risk" | "receipt" | "performance";

export type Suggestion = {
  id: string;
  type: SuggestionType;
  title: string;
  description: string;
  actionLabel: string;
  /** Route to navigate to when the CTA is clicked. */
  to: string;
  /** Optional reference back to the source item, for grouping/dedupe. */
  itemId?: string;
};

const HIGH_AMOUNT = 200_000;
const HIGH_DAYS_LATE = 45;

export function generateSuggestions(
  items: (ActionItem & { status: ActionStatus })[],
): Suggestion[] {
  const out: Suggestion[] = [];
  const openItems = items.filter((i) => i.status === "open");

  // ── 1) Retard répété (same tenant with 2+ open overdue items, OR unpaidMonths ≥ 2)
  const lateByTenant = new Map<string, (ActionItem & { status: ActionStatus })[]>();
  for (const it of openItems) {
    if (it.type !== "overdue_rent" || !it.tenantId) continue;
    if (!lateByTenant.has(it.tenantId)) lateByTenant.set(it.tenantId, []);
    lateByTenant.get(it.tenantId)!.push(it);
  }
  for (const [tenantId, list] of lateByTenant) {
    const worst = list.reduce((a, b) => ((b.unpaidMonths ?? 1) > (a.unpaidMonths ?? 1) ? b : a));
    const lateCount = Math.max(list.length, worst.unpaidMonths ?? 1);
    if (lateCount >= 2) {
      out.push({
        id: `late_pattern:${tenantId}`,
        type: "late_pattern",
        title: "Retards fréquents",
        description: `${worst.tenantName ?? "Ce locataire"} accumule ${lateCount} mois impayés. Un plan de remboursement peut éviter la procédure.`,
        actionLabel: "Créer un plan",
        to: `/tenants/${tenantId}`,
        itemId: worst.id,
      });
    }
  }

  // ── 2) Retard important (montant élevé OU > 45 jours)
  for (const it of openItems) {
    if (it.type !== "overdue_rent") continue;
    const amount = typeof it.amount === "number" ? it.amount : 0;
    const daysLate = typeof it.daysToDue === "number" && it.daysToDue < 0 ? Math.abs(it.daysToDue) : 0;
    if (amount > HIGH_AMOUNT || daysLate > HIGH_DAYS_LATE) {
      out.push({
        id: `high_risk:${it.id}`,
        type: "high_risk",
        title: "Retard important",
        description: `${it.tenantName ?? "Locataire"} — risque élevé. Action recommandée : lancer une procédure formelle.`,
        actionLabel: "Lancer une procédure",
        to: it.tenantId ? `/tenants/${it.tenantId}` : "/alerts",
        itemId: it.id,
      });
    }
  }

  // ── 3) Quittances à préparer (regroupé)
  const receiptCount = openItems.filter((i) => i.type === "receipt_to_prepare").length;
  if (receiptCount >= 2) {
    out.push({
      id: `receipt:batch:${receiptCount}`,
      type: "receipt",
      title: "Quittances à envoyer",
      description: `${receiptCount} quittances sont prêtes à être générées et envoyées en un clic.`,
      actionLabel: "Voir les quittances",
      to: "/receipts",
    });
  }

  // ── 4) Performance dégradée
  const perf = openItems.find((i) => i.type === "low_profitability");
  if (perf?.propertyId) {
    out.push({
      id: `performance:${perf.propertyId}`,
      type: "performance",
      title: "Rentabilité en baisse",
      description: `${perf.propertyName ?? "Un bien"} sous-performe. Analysez les leviers (loyer, charges, vacance).`,
      actionLabel: "Analyser",
      to: `/properties/${perf.propertyId}/performance`,
      itemId: perf.id,
    });
  }

  // Dedupe by id then cap to 2 visible suggestions max — non intrusif.
  const seen = new Set<string>();
  return out.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true))).slice(0, 2);
}

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { currency_code } from "@/types/db";
import { track } from "@/lib/analytics/track";
import { toAmountBucket, toCriticalCountBucket, toOpenCountBucket } from "@/lib/analytics/buckets";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency, formatShortCurrency, FALLBACK_UI_CURRENCY } from "@/lib/format";
import SwipeableCard from "@/components/SwipeableCard";
import {
  computeActionItems,
  applyStatuses,
  setActionStatus,
  type ActionItem,
  type ActionStatus,
  type ActionType,
  type ActionSeverity,
} from "@/lib/action-center";
import {
  AlertOctagon, AlertTriangle, Clock, Bell, CheckCircle2, X, Eye,
  FileText, BellRing, Plus, TrendingDown, CalendarClock, Sparkles,
  Gavel, MessageCircle, UserPlus, RefreshCw, Banknote,
} from "lucide-react";
import { toast } from "sonner";
import CollectPaymentSheet from "@/components/CollectPaymentSheet";
import BulkActionBar from "@/components/BulkActionBar";
import SuggestionCard from "@/components/SuggestionCard";
import { generateSuggestions, type Suggestion } from "@/lib/suggestions";
import { sendManualReminder } from "@/lib/reminders";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { format } from "date-fns";
import { useFeatureGate } from "@/lib/billing/usePlan";
import {
  onCollectSuccess,
  onBulkAttemptBlocked,
  onCriticalLateDetected,
} from "@/lib/billing/conversionTriggers";

type FilterTab = "all" | "critical" | "todo" | "done";
type ResolvedAction = { label: string; shortLabel?: string; icon: any; action: () => void; variant?: "primary" | "secondary" };

const TYPE_META: Record<ActionType, { icon: any; tone: "destructive" | "warning" | "primary" | "muted" }> = {
  overdue_rent:        { icon: AlertOctagon,   tone: "destructive" },
  no_payment_month:    { icon: AlertTriangle,  tone: "warning" },
  lease_ending:        { icon: CalendarClock,  tone: "primary" },
  low_profitability:   { icon: TrendingDown,   tone: "warning" },
  receipt_to_prepare:  { icon: FileText,       tone: "muted" },
};

export default function Alerts() {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<(ActionItem & { status: ActionStatus })[]>([]);
  const [filter, setFilter] = useState<FilterTab>("all");
  const [tick, setTick] = useState(0);
  const [collectItem, setCollectItem] = useState<(ActionItem & { status: ActionStatus }) | null>(null);
  // Local override of displayed amount after a partial collection (id -> remaining due)
  const [partialAdjustments, setPartialAdjustments] = useState<Record<string, number>>({});
  // SMART BUT SIMPLE — dismissed suggestion ids (persisted)
  const [dismissedSuggestions, setDismissedSuggestions] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try { return JSON.parse(localStorage.getItem("inbox.suggestions.dismissed") ?? "[]"); } catch { return []; }
  });
  // BULK FIRST — multi-select state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState<"collect" | "remind" | null>(null);
  const [bulkCollectDialogOpen, setBulkCollectDialogOpen] = useState(false);
  const bulkCollectPendingRef = useRef<(ActionItem & { status: ActionStatus })[] | null>(null);
  const [bulkDialogPreview, setBulkDialogPreview] = useState<{
    lines: string;
    count: number;
    total: string;
  } | null>(null);
  const actionCenterViewTrackedForEntityRef = useRef<string | null>(null);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length === 0) setSelectMode(false);
      return next;
    });
  }
  function enterSelect(id: string) {
    setSelectMode(true);
    setSelectedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }
  function clearSelection() {
    setSelectedIds([]);
    setSelectMode(false);
  }

  useEffect(() => {
    if (!currentEntity) return;
    let alive = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const since = new Date();
        since.setMonth(since.getMonth() - 24);
        const sinceStr = since.toISOString().slice(0, 10);
        const [
          { data: leases, error: e1 },
          { data: payments, error: e2 },
          { data: expenses, error: e3 },
          { data: tenants, error: e4 },
          { data: properties, error: e5 },
        ] = await Promise.all([
          supabase.from("leases").select("id, tenant_id, property_id, rent, charges, start_date, end_date, status, due_day").eq("entity_id", currentEntity.id),
          supabase.from("payments").select("id, amount, paid_on, category, property_id, tenant_id, lease_id, receipt_id").eq("entity_id", currentEntity.id).gte("paid_on", sinceStr),
          supabase.from("expenses").select("amount, spent_on, property_id").eq("entity_id", currentEntity.id).gte("spent_on", sinceStr),
          supabase.from("tenants").select("id, full_name, email, phone").eq("entity_id", currentEntity.id),
          supabase.from("properties").select("id, name, rent, charges, currency, status, country").eq("entity_id", currentEntity.id),
        ]);
        if (!alive) return;
        if (e1 || e2 || e3 || e4 || e5) throw new Error("fetch_failed");
        const computed = computeActionItems({
          leases: (leases ?? []) as any,
          payments: (payments ?? []) as any,
          expenses: (expenses ?? []) as any,
          tenants: (tenants ?? []) as any,
          properties: (properties ?? []) as any,
          entityCountry: currentEntity.country,
          entityCurrency: currentEntity.currency,
        });
        const finalItems = applyStatuses(computed);
        setItems(finalItems);
        if (
          alive &&
          currentEntity &&
          actionCenterViewTrackedForEntityRef.current !== currentEntity.id
        ) {
          actionCenterViewTrackedForEntityRef.current = currentEntity.id;
          const open = finalItems.filter((i) => i.status === "open").length;
          const critical = finalItems.filter((i) => i.status === "open" && i.severity === "critical").length;
          void track("action_center.viewed", {
            open_count_bucket: toOpenCountBucket(open),
            critical_count_bucket: toCriticalCountBucket(critical),
          });
        }
      } catch (err) {
        if (!alive) return;
        setError(t("actionCenter.error"));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [currentEntity, tick, t]);

  // Coherent counters — "todo" includes critical (any open action).
  const counts = useMemo(() => {
    const open = items.filter((i) => i.status === "open");
    return {
      all: items.length,
      open: open.length,
      critical: open.filter((i) => i.severity === "critical").length,
      done: items.filter((i) => i.status === "done" || i.status === "dismissed").length,
    };
  }, [items]);

  // SOFT CONVERSION — fire trigger once when critical items are detected.
  useEffect(() => {
    if (counts.critical > 0) onCriticalLateDetected();
  }, [counts.critical]);

  // Apply local partial-payment overrides so cards keep showing the remaining due
  const itemsWithAdjustments = useMemo(() => {
    if (Object.keys(partialAdjustments).length === 0) return items;
    return items.map((it) =>
      partialAdjustments[it.id] != null ? { ...it, amount: partialAdjustments[it.id] } : it
    );
  }, [items, partialAdjustments]);

  const filtered = useMemo(() => {
    switch (filter) {
      case "critical":
        return itemsWithAdjustments.filter((i) => i.status === "open" && i.severity === "critical");
      case "todo":
        return itemsWithAdjustments.filter((i) => i.status === "open"); // includes critical
      case "done":
        return itemsWithAdjustments.filter((i) => i.status === "done" || i.status === "dismissed");
      default:
        return itemsWithAdjustments;
    }
  }, [itemsWithAdjustments, filter]);

  // SMART BUT SIMPLE — derive lightweight, rule-based suggestions
  const suggestions = useMemo(
    () => generateSuggestions(itemsWithAdjustments).filter((s) => !dismissedSuggestions.includes(s.id)),
    [itemsWithAdjustments, dismissedSuggestions],
  );
  function dismissSuggestion(s: Suggestion) {
    setDismissedSuggestions((prev) => {
      const next = prev.includes(s.id) ? prev : [...prev, s.id];
      try { localStorage.setItem("inbox.suggestions.dismissed", JSON.stringify(next)); } catch { /* noop */ }
      return next;
    });
  }

  function refresh() { setTick((x) => x + 1); }
  function handleResolve(id: string) {
    setActionStatus(id, "done"); refresh();
    toast.success(t("actionCenter.markedDone"));
  }
  function handleDismiss(id: string) {
    setActionStatus(id, "dismissed"); refresh();
    toast(t("actionCenter.dismissed"));
  }
  function handleReopen(id: string) {
    setActionStatus(id, "open"); refresh();
  }

  // BULK FIRST — derived selection info
  const selectedItems = useMemo(
    () => itemsWithAdjustments.filter((it) => selectedIds.includes(it.id)),
    [itemsWithAdjustments, selectedIds],
  );
  const selectedCollectable = useMemo(
    () => selectedItems.filter((it) => typeof it.amount === "number" && it.amount > 0 && it.status === "open"),
    [selectedItems],
  );
  const selectedFollowUp = useMemo(
    () => selectedItems.filter((it) => !!it.tenantId && it.status === "open"),
    [selectedItems],
  );
  const bulkTotal = selectedCollectable.reduce((s, it) => s + (it.amount || 0), 0);
  const bulkCurrency = selectedCollectable[0]?.currency ?? currentEntity?.currency ?? FALLBACK_UI_CURRENCY;

  // FREE vs PRO — bulk actions are PRO-only
  const bulkCollectGate = useFeatureGate("bulk_collect");
  const bulkRemindGate = useFeatureGate("bulk_remind");

  function handleBulkCollect() {
    if (!currentEntity || selectedCollectable.length === 0) return;
    if (!bulkCollectGate.allowed) {
      onBulkAttemptBlocked({
        valuePreview: formatShortCurrency(bulkTotal, bulkCurrency),
      });
      return;
    }
    const list = selectedCollectable
      .map((it) => `• ${it.tenantName ?? "Locataire"} — ${formatCurrency(it.amount, it.currency)}`)
      .join("\n");
    bulkCollectPendingRef.current = [...selectedCollectable];
    setBulkDialogPreview({
      lines: list,
      count: selectedCollectable.length,
      total: formatCurrency(bulkTotal, bulkCurrency),
    });
    setBulkCollectDialogOpen(true);
  }

  async function executeBulkCollectFromDialog() {
    const selected = bulkCollectPendingRef.current;
    setBulkCollectDialogOpen(false);
    bulkCollectPendingRef.current = null;
    setBulkDialogPreview(null);
    if (!currentEntity || !selected?.length) return;
    setBulkBusy("collect");
    const today = format(new Date(), "yyyy-MM-dd");
    const rows = selected.map((it) => ({
      entity_id: currentEntity.id,
      amount: it.amount as number,
      currency: (it.currency ?? currentEntity.currency) as any,
      property_id: it.propertyId ?? null,
      tenant_id: it.tenantId ?? null,
      lease_id: it.leaseId ?? null,
      paid_on: today,
      category: "rent" as any,
    }));
    const { error } = await supabase.from("payments").insert(rows);
    setBulkBusy(null);
    if (error) {
      toast.error(error.message);
      return;
    }
    const totalCollected = selected.reduce((s, it) => s + (typeof it.amount === "number" ? it.amount : 0), 0);
    void track("payment.recorded", {
      payment_source: "action_center_bulk",
      payment_category: "rent",
      amount_bucket: toAmountBucket(totalCollected),
      currency: bulkCurrency as currency_code,
      is_partial: false,
    });
    void track("action_center.cta_clicked", {
      cta_kind: "bulk_collect_confirmed",
      action_type: "none",
      severity: "todo",
    });
    selected.forEach((it) => setActionStatus(it.id, "done"));
    setPartialAdjustments((prev) => {
      const next = { ...prev };
      selected.forEach((it) => {
        delete next[it.id];
      });
      return next;
    });
    toast.success(t("actionCenter.bulkPaymentsSaved", { count: selected.length }));
    clearSelection();
    refresh();
  }

  async function handleBulkRemind() {
    if (selectedFollowUp.length === 0) return;
    if (!bulkRemindGate.allowed) {
      onBulkAttemptBlocked();
      return;
    }
    setBulkBusy("remind");
    let ok = 0;
    let ko = 0;
    await Promise.all(
      selectedFollowUp.map(async (it) => {
        try {
          await sendManualReminder({ tenantId: it.tenantId!, level: 2, channel: "email" });
          ok += 1;
        } catch {
          ko += 1;
        }
      }),
    );
    setBulkBusy(null);
    if (ok > 0) {
      void track("action_center.cta_clicked", {
        cta_kind: "bulk_remind",
        action_type: "none",
        severity: "todo",
      });
      toast.success(t("actionCenter.bulkRemindersSent", { count: ok }));
    }
    if (ko > 0) toast.error(t("actionCenter.bulkRemindersFailed", { count: ko }));
    clearSelection();
  }

  return (
    <div className="space-y-5 pb-24">
      <PageHeader
        title={t("actionCenter.title")}
        subtitle={t("actionCenter.subtitle")}
        right={
          <Button variant="ghost" size="sm" onClick={refresh} aria-label={t("actionCenter.refresh")}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        }
      />

      <div>
        <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t("actionCenter.sectionPriorities")}
        </h2>
        {/* SUMMARY CARDS — three buckets aligned with filter tabs */}
        <section className="grid grid-cols-3 gap-3">
        <SummaryCard
          icon={AlertOctagon}
          tone="destructive"
          label={t("actionCenter.critical")}
          count={counts.critical}
          onClick={() => {
            void track("action_center.cta_clicked", {
              cta_kind: "summary_critical",
              action_type: "none",
              severity: "critical",
            });
            setFilter("critical");
          }}
          active={filter === "critical"}
        />
        <SummaryCard
          icon={Clock}
          tone="primary"
          label={t("actionCenter.todo")}
          count={counts.open}
          onClick={() => {
            void track("action_center.cta_clicked", {
              cta_kind: "summary_todo",
              action_type: "none",
              severity: "todo",
            });
            setFilter("todo");
          }}
          active={filter === "todo"}
        />
        <SummaryCard
          icon={CheckCircle2}
          tone="success"
          label={t("actionCenter.filterDone")}
          count={counts.done}
          onClick={() => {
            void track("action_center.cta_clicked", {
              cta_kind: "summary_done",
              action_type: "none",
              severity: "todo",
            });
            setFilter("done");
          }}
          active={filter === "done"}
        />
        </section>
      </div>

      <div>
        <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t("actionCenter.sectionQueue")}
        </h2>
        {/* FILTER TABS */}
        <div className="flex items-center gap-1.5 overflow-x-auto rounded-2xl bg-muted/60 p-1">
        <FilterTabBtn
          active={filter === "all"}
          onClick={() => {
            void track("action_center.cta_clicked", {
              cta_kind: "filter_all",
              action_type: "none",
              severity: "todo",
            });
            setFilter("all");
          }}
          label={t("actionCenter.filterAll")}
          count={counts.all}
        />
        <FilterTabBtn
          active={filter === "critical"}
          onClick={() => {
            void track("action_center.cta_clicked", {
              cta_kind: "filter_critical",
              action_type: "none",
              severity: "critical",
            });
            setFilter("critical");
          }}
          label={t("actionCenter.filterCritical")}
          count={counts.critical}
        />
        <FilterTabBtn
          active={filter === "todo"}
          onClick={() => {
            void track("action_center.cta_clicked", {
              cta_kind: "filter_todo",
              action_type: "none",
              severity: "todo",
            });
            setFilter("todo");
          }}
          label={t("actionCenter.filterTodo")}
          count={counts.open}
        />
        <FilterTabBtn
          active={filter === "done"}
          onClick={() => {
            void track("action_center.cta_clicked", {
              cta_kind: "filter_done",
              action_type: "none",
              severity: "todo",
            });
            setFilter("done");
          }}
          label={t("actionCenter.filterDone")}
          count={counts.done}
        />
        </div>
      </div>

      {/* LIST */}
      {loading ? (
        <ActionSkeletonList />
      ) : error ? (
        <EmptyState icon={AlertTriangle} title={t("actionCenter.error")} description={t("actionCenter.errorDesc")} />
      ) : filtered.length === 0 ? (
        filter === "done" ? (
          <EmptyState
            icon={CheckCircle2}
            title={t("actionCenter.noneDone")}
            description={t("actionCenter.noneDoneDesc")}
            valueChips={[
              { label: t("actionCenter.emptyDoneChip1"), Icon: Clock },
              { label: t("actionCenter.emptyDoneChip2"), Icon: Bell },
            ]}
          />
        ) : (
          <EmptyState
            variant="success"
            icon={CheckCircle2}
            title={t("actionCenter.allClear")}
            description={t("actionCenter.allClearDesc")}
            valueChips={[
              { label: t("actionCenter.emptyHealthyChip1"), Icon: Banknote },
              { label: t("actionCenter.emptyHealthyChip2"), Icon: BellRing },
              { label: t("actionCenter.emptyHealthyChip3"), Icon: Sparkles },
            ]}
          />
        )
      ) : (
        <ul className={`space-y-2.5 ${selectedIds.length > 0 ? "pb-24" : ""}`}>
          {filtered.map((item, idx) => {
            const collectable = typeof item.amount === "number" && item.amount > 0;
            const canFollowUp = !!item.tenantId && item.status === "open";
            const isSelected = selectedIds.includes(item.id);
            // SMART BUT SIMPLE — inject suggestions after the 1st card (max 2)
            const showSuggestionsHere =
              idx === 0 &&
              !selectMode &&
              filter !== "done" &&
              suggestions.length > 0;
            return (
              <Fragment key={item.id}>
                <SwipeableCard
                  // En mode sélection, on désactive le swipe pour éviter conflits gestes
                  disabled={item.status !== "open" || selectMode}
                  rightAction={collectable ? {
                    label: t("actionCenter.swipeCollectLabel", {
                      amount: formatShortCurrency(item.amount, item.currency),
                    }),
                    icon: <Banknote className="h-4 w-4" aria-hidden />,
                    bg: "bg-emerald-600",
                    confirmAmount: item.amount,
                    confirmLabel: t("actionCenter.swipeCollectConfirm", {
                      amount: formatCurrency(item.amount, item.currency),
                    }),
                    onTrigger: () => setCollectItem(item),
                  } : undefined}
                  leftAction={canFollowUp ? {
                    label: t("actionCenter.swipeFollowUp"),
                    icon: <MessageCircle className="h-4 w-4" aria-hidden />,
                    bg: "bg-orange-500",
                    onTrigger: () => {
                      toast.success(t("actionCenter.toastFollowUpNavigate"));
                      navigate(`/tenants/${item.tenantId}`);
                    },
                  } : undefined}
                >
                  <ActionCard
                    item={item}
                    onResolve={handleResolve}
                    onDismiss={handleDismiss}
                    onReopen={handleReopen}
                    onCollect={(it) => setCollectItem(it)}
                    navigate={navigate}
                    t={t}
                    selectMode={selectMode}
                    selected={isSelected}
                    onToggleSelect={() => toggleSelect(item.id)}
                    onLongPress={() => enterSelect(item.id)}
                  />
                </SwipeableCard>
                {showSuggestionsHere && suggestions.map((s) => (
                  <SuggestionCard
                    key={s.id}
                    suggestion={s}
                    onAction={(sg) => navigate(sg.to)}
                    onDismiss={dismissSuggestion}
                  />
                ))}
              </Fragment>
            );
          })}
        </ul>
      )}

      <AlertDialog
        open={bulkCollectDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setBulkCollectDialogOpen(false);
            bulkCollectPendingRef.current = null;
            setBulkDialogPreview(null);
          }
        }}
      >
        <AlertDialogContent className="max-h-[85vh] gap-4 rounded-2xl sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("actionCenter.bulkCollectTitle")}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-left text-muted-foreground">
                <p>{t("actionCenter.bulkCollectDescription")}</p>
                {bulkDialogPreview && (
                  <>
                    <p className="text-xs font-semibold uppercase tracking-wide text-foreground/80">
                      {t("actionCenter.bulkCollectLinesLabel")} ({bulkDialogPreview.count}) ·{" "}
                      {bulkDialogPreview.total}
                    </p>
                    <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-border/60 bg-muted/40 p-3 font-sans text-xs leading-relaxed text-foreground">
                      {bulkDialogPreview.lines}
                    </pre>
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
            <AlertDialogCancel className="mt-0 min-h-11 w-full rounded-xl sm:w-auto">
              {t("actionCenter.bulkCollectCancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 w-full rounded-xl sm:w-auto"
              onClick={(e) => {
                e.preventDefault();
                void executeBulkCollectFromDialog();
              }}
            >
              {t("actionCenter.bulkCollectConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CollectPaymentSheet
        open={!!collectItem}
        onOpenChange={(o) => { if (!o) setCollectItem(null); }}
        item={collectItem}
        entityId={currentEntity?.id ?? null}
        onSuccess={(collected, isFull) => {
          if (!collectItem) return;
          if (isFull) {
            setActionStatus(collectItem.id, "done");
            setPartialAdjustments((prev) => {
              const { [collectItem.id]: _, ...rest } = prev;
              return rest;
            });
            refresh();
          } else {
            const prevAmount = typeof collectItem.amount === "number" ? collectItem.amount : 0;
            const remaining = Math.max(0, prevAmount - collected);
            setPartialAdjustments((prev) => ({ ...prev, [collectItem.id]: remaining }));
          }
          setCollectItem(null);
          // SOFT CONVERSION — milestone toast after N successful collects
          onCollectSuccess();
        }}
      />

      <BulkActionBar
        count={selectedIds.length}
        totalAmount={bulkTotal}
        currency={bulkCurrency}
        collectableCount={selectedCollectable.length}
        followUpCount={selectedFollowUp.length}
        busy={bulkBusy}
        onCollect={handleBulkCollect}
        onRemind={handleBulkRemind}
        onClear={clearSelection}
      />
    </div>
  );
}

/* ---------- Sub-components ---------- */

function ActionSkeletonList() {
  return (
    <ul className="space-y-2.5">
      {[0, 1, 2].map((i) => (
        <li key={i} className="card-surface p-4">
          <div className="flex items-start gap-3">
            <Skeleton className="h-10 w-10 rounded-xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-7 w-24 rounded-lg" />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function SummaryCard({
  icon: Icon, tone, label, count, onClick, active,
}: {
  icon: any;
  tone: "destructive" | "warning" | "primary" | "success";
  label: string;
  count: number;
  onClick: () => void;
  active: boolean;
}) {
  const toneCls =
    tone === "destructive" ? "bg-destructive/10 text-destructive"
    : tone === "warning" ? "bg-warning/10 text-warning"
    : tone === "success" ? "bg-success/10 text-success"
    : "bg-primary-soft text-primary";
  return (
    <button
      onClick={onClick}
      className={`card-surface p-4 text-left transition active:scale-[0.97] ${active ? "ring-2 ring-primary/30" : ""}`}
    >
      <div className="flex items-center justify-between">
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${toneCls}`}>
          <Icon className="h-4 w-4" />
        </span>
        <span className="text-2xl font-bold tabular-nums">{count}</span>
      </div>
      <div className="mt-2 text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
    </button>
  );
}

function FilterTabBtn({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
        active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {label}
      <span
        className={`rounded-full px-1.5 text-[10px] font-bold tabular-nums ${
          active ? "bg-primary/15 text-primary" : "bg-muted-foreground/15 text-muted-foreground"
        }`}
      >
        {count}
      </span>
    </button>
  );
}

function severityBadge(sev: ActionSeverity, t: (k: string) => string) {
  if (sev === "critical") return { cls: "bg-destructive/10 text-destructive border-destructive/20", label: t("actionCenter.sevCritical") };
  if (sev === "warning") return { cls: "bg-warning/10 text-warning border-warning/20", label: t("actionCenter.sevWarning") };
  return { cls: "bg-primary-soft text-primary border-primary/20", label: t("actionCenter.sevTodo") };
}

/** Resolve a smart CTA hint to a label + icon + onClick. */
function resolvePrimaryCta(
  item: ActionItem,
  navigate: (p: string) => void,
  t: (k: string) => string,
): ResolvedAction | null {
  switch (item.ctaHint) {
    case "complete_contact":
      return {
        label: t("actionCenter.cta.completeContact"),
        icon: UserPlus,
        action: () => item.tenantId && navigate(`/tenants/${item.tenantId}`),
      };
    case "remind":
      return {
        label: t("actionCenter.cta.remind"),
        icon: item.contactChannel === "whatsapp" ? MessageCircle : BellRing,
        action: () => item.tenantId && navigate(`/tenants/${item.tenantId}`),
      };
    case "follow_up":
      return {
        label: t("actionCenter.cta.followUp"),
        icon: BellRing,
        action: () => item.tenantId && navigate(`/tenants/${item.tenantId}`),
      };
    case "legal":
      return {
        label: t("actionCenter.cta.legal"),
        icon: Gavel,
        action: () => item.tenantId && navigate(`/tenants/${item.tenantId}`),
      };
    case "add_payment":
      return {
        label: t("actionCenter.cta.addPayment"),
        icon: Plus,
        action: () => navigate("/finances"),
      };
    case "view_lease":
      return {
        label: t("actionCenter.cta.viewLease"),
        icon: Eye,
        action: () => item.leaseId && navigate(`/leases/${item.leaseId}/edit`),
      };
    case "analyze":
      return {
        label: t("actionCenter.cta.analyze"),
        icon: Sparkles,
        action: () => item.propertyId && navigate(`/properties/${item.propertyId}/performance`),
      };
    case "generate_receipt":
      return {
        label: t("actionCenter.cta.generate"),
        icon: FileText,
        action: () => navigate("/receipts"),
      };
    default:
      return null;
  }
}

function trackActionCenterCta(item: ActionItem, cta_kind: string) {
  void track("action_center.cta_clicked", {
    cta_kind,
    action_type: item.type,
    severity: item.severity,
  });
}

function openQuickPayment(item: ActionItem, navigate: (p: string) => void) {
  return () => {
    const params = new URLSearchParams({ type: "income" });
    if (typeof item.amount === "number" && item.amount > 0) params.set("amount", String(item.amount));
    if (item.currency) params.set("currency", item.currency);
    if (item.propertyId) params.set("propertyId", item.propertyId);
    navigate(`/finances?${params.toString()}`);
  };
}

function ActionCard({
  item, onResolve, onDismiss, onReopen, onCollect, navigate, t,
  selectMode, selected, onToggleSelect, onLongPress,
}: {
  item: ActionItem & { status: ActionStatus };
  onResolve: (id: string) => void;
  onDismiss: (id: string) => void;
  onReopen: (id: string) => void;
  onCollect: (item: ActionItem & { status: ActionStatus }) => void;
  navigate: (path: string) => void;
  t: (k: string) => string;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect: () => void;
  onLongPress: () => void;
}) {
  // Long-press detection (mobile-first) — 500ms hold enters selection mode
  const longPressTimer = useRef<number | null>(null);
  const longPressFired = useRef(false);
  const startPress = () => {
    if (selectMode || item.status !== "open") return;
    longPressFired.current = false;
    longPressTimer.current = window.setTimeout(() => {
      longPressFired.current = true;
      try { (navigator as any).vibrate?.(15); } catch { /* noop */ }
      onLongPress();
    }, 500);
  };
  const cancelPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };
  const handleCardClick = (e: React.MouseEvent) => {
    if (longPressFired.current) {
      e.preventDefault();
      e.stopPropagation();
      longPressFired.current = false;
      return;
    }
    if (selectMode && item.status === "open") {
      e.preventDefault();
      e.stopPropagation();
      onToggleSelect();
    }
  };
  const meta = TYPE_META[item.type];
  const Icon = meta.icon;
  const sev = severityBadge(item.severity, t);
  const isClosed = item.status !== "open";
  const ctaFromHint = resolvePrimaryCta(item, navigate, t);
  const hasCollectableAmount = typeof item.amount === "number" && item.amount > 0;
  /**
   * UX RULE — CASH FIRST ABSOLUTE
   * Si amount > 0, le bouton primaire visible doit être "Encaisser [montant]".
   * Aucune autre action ne peut être primaire dans ce cas.
   */
  const primaryAction: ResolvedAction | null = hasCollectableAmount
    ? {
        label: `Encaisser ${formatCurrency(item.amount, item.currency)}`,
        shortLabel: `Encaisser ${formatShortCurrency(item.amount, item.currency)}`,
        icon: Banknote,
        variant: "primary",
        action: () => onCollect(item),
      }
    : ctaFromHint;
  const secondaryActions: ResolvedAction[] = hasCollectableAmount && ctaFromHint && item.ctaHint !== "add_payment"
    ? [{ ...ctaFromHint, variant: "secondary" }]
    : [];

  if (import.meta.env.DEV && primaryAction) {
    console.info("[InboxActionCard] primaryAction", item.id, primaryAction.label);
  }

  const secondaryCta = item.propertyId
    ? { label: t("actionCenter.cta.viewProperty"), to: `/properties/${item.propertyId}` }
    : item.tenantId
    ? { label: t("actionCenter.cta.viewTenant"), to: `/tenants/${item.tenantId}` }
    : null;

  const toneIcon =
    meta.tone === "destructive" ? "bg-destructive/10 text-destructive"
    : meta.tone === "warning" ? "bg-warning/10 text-warning"
    : meta.tone === "primary" ? "bg-primary-soft text-primary"
    : "bg-muted text-muted-foreground";

  // Build context line: property · tenant
  const contextParts = [item.propertyName, item.tenantName].filter(Boolean) as string[];

  return (
    <li
      className={`card-surface relative overflow-hidden p-4 transition-colors ${isClosed ? "opacity-60" : ""} ${selected ? "border-primary bg-primary/5 ring-1 ring-primary" : ""} ${selectMode && !isClosed ? "cursor-pointer select-none" : ""}`}
      onPointerDown={startPress}
      onPointerUp={cancelPress}
      onPointerLeave={cancelPress}
      onPointerCancel={cancelPress}
      onClickCapture={handleCardClick}
    >
      <div className="flex items-start gap-3">
        {selectMode && !isClosed ? (
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center">
            <Checkbox checked={selected} onCheckedChange={() => onToggleSelect()} aria-label="Sélectionner" />
          </span>
        ) : (
          <span className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl ${toneIcon}`}>
            <Icon className="h-5 w-5" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          {/* Title row + severity badge */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 text-sm font-semibold">{item.title}</div>
            <span className={`inline-flex flex-shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${sev.cls}`}>
              {sev.label}
            </span>
          </div>

          {/* Amount — prominent, uses entity/property currency */}
          {item.amount != null && item.currency && (
            <div className="mt-1.5 text-lg font-bold tabular-nums leading-none">
              {formatCurrency(item.amount, item.currency)}
            </div>
          )}

          {/* Short description (e.g. "5 mois impayés") */}
          {item.description && (
            <div className="mt-1 text-xs font-medium text-foreground/80">{item.description}</div>
          )}

          {/* Context: property · tenant */}
          {contextParts.length > 0 && (
            <div className="mt-1 truncate text-[11px] text-muted-foreground">
              {contextParts.join(" · ")}
            </div>
          )}

          {/* Detail row (delay specifics) */}
          {item.detail && (
            <div className="mt-1 text-[11px] text-muted-foreground/80">{item.detail}</div>
          )}

          {/* Actions */}
          {!isClosed ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {primaryAction && (
                <Button
                  size="sm"
                  className="h-8 rounded-lg"
                  onClick={() => {
                    trackActionCenterCta(item, hasCollectableAmount ? "primary_collect" : "primary_cta_hint");
                    primaryAction.action();
                  }}
                >
                  <primaryAction.icon className="mr-1 h-3.5 w-3.5" />
                  {primaryAction.shortLabel ? (
                    <>
                      <span className="sm:hidden">{primaryAction.shortLabel}</span>
                      <span className="hidden sm:inline">{primaryAction.label}</span>
                    </>
                  ) : (
                    primaryAction.label
                  )}
                </Button>
              )}
              {secondaryActions.map((action) => (
                <Button
                  key={action.label}
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-lg"
                  onClick={() => {
                    trackActionCenterCta(item, "secondary_cta_hint");
                    action.action();
                  }}
                >
                  <action.icon className="mr-1 h-3.5 w-3.5" /> {action.label}
                </Button>
              ))}
              {secondaryCta && (
                <Link
                  to={secondaryCta.to}
                  onClick={() =>
                    trackActionCenterCta(item, item.propertyId ? "view_property" : "view_tenant")
                  }
                >
                  <Button size="sm" variant="outline" className="h-8 rounded-lg">
                    <Eye className="mr-1 h-3.5 w-3.5" /> {secondaryCta.label}
                  </Button>
                </Link>
              )}
              <div className="ml-auto flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg text-success hover:text-success"
                  onClick={() => {
                    trackActionCenterCta(item, "mark_done");
                    onResolve(item.id);
                  }}
                  aria-label={t("actionCenter.markDone")}
                >
                  <CheckCircle2 className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg text-muted-foreground"
                  onClick={() => {
                    trackActionCenterCta(item, "dismiss");
                    onDismiss(item.id);
                  }}
                  aria-label={t("actionCenter.dismiss")}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted-foreground">
                {item.status === "done" ? "✓ " + t("actionCenter.statusDone") : "⊘ " + t("actionCenter.statusDismissed")}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 rounded-lg text-xs"
                onClick={() => {
                  trackActionCenterCta(item, "reopen");
                  onReopen(item.id);
                }}
              >
                {t("actionCenter.reopen")}
              </Button>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

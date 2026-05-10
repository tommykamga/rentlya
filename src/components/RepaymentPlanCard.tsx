import { useEffect, useMemo, useState } from "react";
import {
  fetchTenantPlans,
  summarizePlan,
  createPlan,
  updatePlanStatus,
  addAllocation,
  type RepaymentPlan,
  type RepaymentAllocation,
} from "@/lib/repayment-plans";
import { formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  MoreHorizontal,
  PauseCircle,
  PlayCircle,
  Plus,
  Wallet,
  XCircle,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import { fr as frLocale } from "date-fns/locale";
import { toast } from "sonner";
import type { currency_code } from "@/types/db";
import { useTranslation } from "@/contexts/I18nContext";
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

function getErrorMessage(e: unknown): string | null {
  if (e && typeof e === "object" && "message" in e) {
    const msg = (e as { message?: unknown }).message;
    return typeof msg === "string" ? msg : null;
  }
  return null;
}

type Props = {
  entityId: string;
  tenantId: string;
  /** Active lease id (preferred when multiple) */
  leaseId: string | null;
  /** Current outstanding debt (from situation.remaining) — used to pre-fill */
  suggestedDebt: number;
  currency: currency_code;
  /** Refresh parent data after a change */
  onChanged?: () => void;
};

export default function RepaymentPlanCard({
  entityId,
  tenantId,
  leaseId,
  suggestedDebt,
  currency,
  onChanged,
}: Props) {
  const { t } = useTranslation();
  const [plans, setPlans] = useState<RepaymentPlan[]>([]);
  const [allocs, setAllocs] = useState<RepaymentAllocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [allocOpen, setAllocOpen] = useState<RepaymentPlan | null>(null);
  const [cancelPlanOpen, setCancelPlanOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { plans, allocations } = await fetchTenantPlans(entityId, tenantId);
      setPlans(plans);
      setAllocs(allocations);
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) ?? "Erreur");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId, tenantId]);

  const activePlan = useMemo(() => plans.find((p) => p.status === "active"), [plans]);
  const otherPlans = useMemo(() => plans.filter((p) => p.id !== activePlan?.id), [plans, activePlan]);

  const handleCreated = async () => {
    setCreateOpen(false);
    await load();
    onChanged?.();
  };

  return (
    <div className="card-surface space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Plan de remboursement
          </div>
          <div className="text-[11px] text-muted-foreground">
            Étalement d'une dette locataire
          </div>
        </div>
        {!activePlan && (
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button size="sm" className="rounded-xl" disabled={suggestedDebt <= 0}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                Mettre en place un plan
              </Button>
            </DialogTrigger>
            <CreatePlanDialog
              entityId={entityId}
              tenantId={tenantId}
              leaseId={leaseId}
              suggestedDebt={suggestedDebt}
              currency={currency}
              onCreated={handleCreated}
            />
          </Dialog>
        )}
      </div>

      {!activePlan && suggestedDebt <= 0 && otherPlans.length === 0 && (
        <div className="rounded-lg border border-dashed border-border bg-muted/30 p-3 text-xs text-muted-foreground">
          Aucune dette en cours. Le plan s'activera automatiquement si une dette apparaît.
        </div>
      )}

      {activePlan && (
        <ActivePlanView
          plan={activePlan}
          allocations={allocs}
          currency={currency}
          onAllocate={() => setAllocOpen(activePlan)}
          onPause={async () => {
            await updatePlanStatus(activePlan.id, "paused");
            toast.success("Plan suspendu");
            await load();
            onChanged?.();
          }}
          onCancel={() => setCancelPlanOpen(true)}
        />
      )}

      {otherPlans.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            Plans précédents ({otherPlans.length})
          </summary>
          <ul className="mt-2 space-y-2">
            {otherPlans.map((p) => {
              const s = summarizePlan(p, allocs);
              return (
                <li key={p.id} className="flex items-center justify-between rounded-lg border border-border bg-background/50 px-3 py-2">
                  <div>
                    <div className="text-xs font-medium capitalize">
                      {format(parseISO(p.start_date), "MMM yyyy", { locale: frLocale })}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {formatMoney(s.totalRepaid, currency)} / {formatMoney(p.total_debt, currency)}
                    </div>
                  </div>
                  <Badge variant="outline" className="text-[10px]">
                    {p.status === "completed" ? "Terminé" : p.status === "cancelled" ? "Annulé" : p.status === "paused" ? "Suspendu" : p.status}
                  </Badge>
                  {p.status === "paused" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 rounded-lg"
                      onClick={async () => {
                        await updatePlanStatus(p.id, "active");
                        toast.success("Plan réactivé");
                        await load();
                        onChanged?.();
                      }}
                    >
                      <PlayCircle className="mr-1 h-3 w-3" />
                      Reprendre
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {/* Allocation dialog */}
      <Dialog open={!!allocOpen} onOpenChange={(o) => !o && setAllocOpen(null)}>
        {allocOpen && (
          <AllocateDialog
            plan={allocOpen}
            allocations={allocs}
            currency={currency}
            onDone={async () => {
              setAllocOpen(null);
              await load();
              onChanged?.();
            }}
          />
        )}
      </Dialog>

      <AlertDialog open={cancelPlanOpen} onOpenChange={setCancelPlanOpen}>
        <AlertDialogContent className="max-w-md rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("repaymentPlan.cancelTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("repaymentPlan.cancelDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
            <AlertDialogCancel className="mt-0 min-h-11 w-full rounded-xl sm:w-auto">
              {t("common.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 w-full rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90 sm:w-auto"
              onClick={async (e) => {
                e.preventDefault();
                if (!activePlan) return;
                setCancelPlanOpen(false);
                await updatePlanStatus(activePlan.id, "cancelled");
                toast.success("Plan annulé");
                await load();
                onChanged?.();
              }}
            >
              {t("repaymentPlan.cancelConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------- Active plan visualization ----------
function ActivePlanView({
  plan,
  allocations,
  currency,
  onAllocate,
  onPause,
  onCancel,
}: {
  plan: RepaymentPlan;
  allocations: RepaymentAllocation[];
  currency: currency_code;
  onAllocate: () => void;
  onPause: () => void;
  onCancel: () => void;
}) {
  const s = summarizePlan(plan, allocations);
  const pct = Math.round(s.progress * 100);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Badge className="border-0 bg-emerald-100 text-emerald-700">
          <CheckCircle2 className="mr-1 h-3 w-3" />
          Plan actif
        </Badge>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onPause}>
              <PauseCircle className="mr-2 h-4 w-4" />
              Suspendre
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onCancel} className="text-destructive">
              <XCircle className="mr-2 h-4 w-4" />
              Annuler
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <div className="text-muted-foreground">Dette initiale</div>
          <div className="font-semibold">{formatMoney(plan.total_debt, currency)}</div>
        </div>
        <div>
          <div className="text-muted-foreground">Mensualité</div>
          <div className="font-semibold">{formatMoney(plan.monthly_amount, currency)}</div>
        </div>
        <div>
          <div className="text-muted-foreground">Remboursé</div>
          <div className="font-semibold text-emerald-600">{formatMoney(s.totalRepaid, currency)}</div>
        </div>
        <div>
          <div className="text-muted-foreground">Reste</div>
          <div className="font-semibold text-rose-600">{formatMoney(s.remaining, currency)}</div>
        </div>
      </div>

      <div className="space-y-1">
        <Progress value={pct} className="h-2" />
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{pct}% remboursé</span>
          {s.estimatedEndDate && (
            <span className="capitalize">
              Fin prévue : {format(parseISO(s.estimatedEndDate), "MMM yyyy", { locale: frLocale })}
            </span>
          )}
        </div>
      </div>

      {plan.include_in_rent && (
        <div className="flex items-start gap-2 rounded-lg bg-primary-soft px-3 py-2 text-[11px] text-primary">
          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>
            Mensualité incluse automatiquement dans les paiements de loyer (priorité dette).
          </span>
        </div>
      )}

      <Button size="sm" variant="outline" className="w-full rounded-lg" onClick={onAllocate}>
        <Wallet className="mr-1 h-3.5 w-3.5" />
        Enregistrer un remboursement
      </Button>
    </div>
  );
}

// ---------- Create plan dialog ----------
function CreatePlanDialog({
  entityId,
  tenantId,
  leaseId,
  suggestedDebt,
  currency,
  onCreated,
}: {
  entityId: string;
  tenantId: string;
  leaseId: string | null;
  suggestedDebt: number;
  currency: currency_code;
  onCreated: () => void;
}) {
  const [totalDebt, setTotalDebt] = useState(String(Math.round(suggestedDebt)));
  const [monthly, setMonthly] = useState("");
  const [startDate, setStartDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [includeInRent, setIncludeInRent] = useState(true);
  const [saving, setSaving] = useState(false);

  const monthlyNum = Number(monthly) || 0;
  const totalNum = Number(totalDebt) || 0;
  const months = monthlyNum > 0 ? Math.ceil(totalNum / monthlyNum) : 0;

  const submit = async () => {
    if (totalNum <= 0) return toast.error("Montant total invalide");
    if (monthlyNum <= 0) return toast.error("Mensualité invalide");
    setSaving(true);
    try {
      await createPlan({
        entity_id: entityId,
        tenant_id: tenantId,
        lease_id: leaseId,
        total_debt: totalNum,
        monthly_amount: monthlyNum,
        start_date: startDate,
        include_in_rent: includeInRent,
      });
      toast.success("Plan de remboursement créé");
      onCreated();
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) ?? "Erreur");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Nouveau plan de remboursement</DialogTitle>
      </DialogHeader>
      <div className="space-y-3 py-2">
        <div className="space-y-1.5">
          <Label>Montant total de la dette</Label>
          <Input
            type="number"
            step="0.01"
            value={totalDebt}
            onChange={(e) => setTotalDebt(e.target.value)}
          />
          {suggestedDebt > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Suggestion (dette actuelle) : {formatMoney(suggestedDebt, currency)}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label>Mensualité de remboursement</Label>
          <Input
            type="number"
            step="0.01"
            value={monthly}
            onChange={(e) => setMonthly(e.target.value)}
            placeholder="ex: 20000"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Date de début</Label>
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        {months > 0 && (
          <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs">
            Durée estimée : <span className="font-semibold">{months} mois</span>
          </div>
        )}
        <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
          <div>
            <div className="text-sm font-medium">Inclure dans le loyer mensuel</div>
            <div className="text-[11px] text-muted-foreground">
              Les paiements seront automatiquement répartis (dette d'abord, puis loyer).
            </div>
          </div>
          <Switch checked={includeInRent} onCheckedChange={setIncludeInRent} />
        </div>
      </div>
      <DialogFooter>
        <Button onClick={submit} disabled={saving} className="w-full rounded-xl">
          <Banknote className="mr-1 h-4 w-4" />
          {saving ? "Création..." : "Créer le plan"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

// ---------- Allocate (manual repayment) dialog ----------
function AllocateDialog({
  plan,
  allocations,
  currency,
  onDone,
}: {
  plan: RepaymentPlan;
  allocations: RepaymentAllocation[];
  currency: currency_code;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const s = summarizePlan(plan, allocations);
  const [amount, setAmount] = useState(String(Math.round(s.monthlyExpectedNow)));
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [saving, setSaving] = useState(false);
  const [exceedOpen, setExceedOpen] = useState(false);

  const persistAllocation = async (rawAmt: number) => {
    const capped = Math.min(Math.max(rawAmt, 0), s.remaining);
    if (capped <= 0) {
      setExceedOpen(false);
      return toast.error("Montant invalide");
    }
    setExceedOpen(false);
    setSaving(true);
    try {
      await addAllocation({
        entity_id: plan.entity_id,
        plan_id: plan.id,
        amount: capped,
        allocated_on: date,
      });
      toast.success("Remboursement enregistré");
      onDone();
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) ?? "Erreur");
    } finally {
      setSaving(false);
    }
  };

  const submit = async () => {
    const amt = Number(amount) || 0;
    if (amt <= 0) return toast.error("Montant invalide");
    if (amt > s.remaining) {
      setExceedOpen(true);
      return;
    }
    await persistAllocation(amt);
  };

  return (
    <>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Enregistrer un remboursement</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs">
            Reste à rembourser : <span className="font-semibold">{formatMoney(s.remaining, currency)}</span>
          </div>
          <div className="space-y-1.5">
            <Label>Montant</Label>
            <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Date</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => void submit()} disabled={saving} className="min-h-11 w-full rounded-xl">
            {saving ? "Enregistrement..." : "Enregistrer"}
          </Button>
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={exceedOpen} onOpenChange={setExceedOpen}>
        <AlertDialogContent className="max-w-md rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("repaymentPlan.exceedsTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("repaymentPlan.exceedsDescription", {
                amount: formatMoney(s.remaining, currency),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
            <AlertDialogCancel className="mt-0 min-h-11 w-full rounded-xl sm:w-auto">
              {t("common.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 w-full rounded-xl sm:w-auto"
              onClick={(e) => {
                e.preventDefault();
                void persistAllocation(Number(amount) || 0);
              }}
            >
              {t("repaymentPlan.exceedsConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Loader2, AlertTriangle, History as HistoryIcon, HandCoins } from "lucide-react";
import { toast } from "sonner";
import StickyCta from "@/components/StickyCta";
import { generateLeaseHistory } from "@/lib/receipts-history";
import { clearRevisionCache, fetchRevisions } from "@/lib/lease-revisions";

type Lease = {
  id: string;
  entity_id: string;
  tenant_id: string;
  property_id: string;
  start_date: string;
  end_date: string | null;
  rent: number;
  charges: number;
  deposit: number;
  due_day: number;
  frequency: "monthly" | "weekly" | "nightly";
  status: "active" | "ended" | "archived";
  notes: string | null;
  reference: string | null;
  contract_url: string | null;
  housing_aid_enabled: boolean | null;
  housing_aid_type: string | null;
  housing_aid_amount: number | null;
  housing_aid_payee: string | null;
  housing_aid_start_date: string | null;
  housing_aid_end_date: string | null;
  housing_aid_mode: string | null;
};

type AuditEntry = {
  id: string;
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
  note: string | null;
};

type RevisionScope = "future" | "from_date" | "all_history";

export default function LeaseEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const [search] = useSearchParams();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lease, setLease] = useState<Lease | null>(null);
  const [tenants, setTenants] = useState<any[]>([]);
  const [props, setProps] = useState<any[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [form, setForm] = useState<any>(null);

  // Revision-scope dialog state
  const [scopeDialogOpen, setScopeDialogOpen] = useState(false);
  const [scope, setScope] = useState<RevisionScope>("future");
  const [scopeDate, setScopeDate] = useState<string>(
    new Date().toISOString().slice(0, 10),
  );
  const [revisionReason, setRevisionReason] = useState<string>("");

  useEffect(() => {
    if (!id) return;
    (async () => {
      setLoading(true);
      const { data: l } = await supabase
        .from("leases")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (!l) {
        toast.error(t("common.notFound"));
        navigate(-1);
        return;
      }
      const lease = l as Lease;
      setLease(lease);
      setForm({
        tenant_id: lease.tenant_id,
        property_id: lease.property_id,
        start_date: lease.start_date,
        end_date: lease.end_date ?? "",
        rent: String(lease.rent ?? 0),
        charges: String(lease.charges ?? 0),
        deposit: String(lease.deposit ?? 0),
        due_day: String(lease.due_day ?? 5),
        frequency: lease.frequency,
        status: lease.status,
        notes: lease.notes ?? "",
        reference: lease.reference ?? "",
        housing_aid_enabled: !!lease.housing_aid_enabled,
        housing_aid_type: lease.housing_aid_type ?? "apl",
        housing_aid_amount: String(lease.housing_aid_amount ?? 0),
        housing_aid_payee: lease.housing_aid_payee ?? "landlord",
        housing_aid_start_date: lease.housing_aid_start_date ?? "",
        housing_aid_end_date: lease.housing_aid_end_date ?? "",
        housing_aid_mode: lease.housing_aid_mode ?? "monthly",
      });
      const [{ data: tt }, { data: p }, { data: a }] = await Promise.all([
        supabase
          .from("tenants")
          .select("id, full_name")
          .eq("entity_id", lease.entity_id),
        supabase
          .from("properties")
          .select("id, name")
          .eq("entity_id", lease.entity_id)
          .neq("status", "archived"),
        supabase
          .from("lease_audit_log" as any)
          .select("*")
          .eq("lease_id", id)
          .order("created_at", { ascending: false })
          .limit(50),
      ]);
      setTenants(tt ?? []);
      setProps(p ?? []);
      setAudit(((a as any) ?? []) as AuditEntry[]);
      setLoading(false);
    })();
  }, [id]);

  const initialRent = Number(lease?.rent ?? 0);
  const initialCharges = Number(lease?.charges ?? 0);
  const newRent = Number(form?.rent ?? 0);
  const newCharges = Number(form?.charges ?? 0);
  const rentChanged = lease ? newRent !== initialRent : false;
  const chargesChanged = lease ? newCharges !== initialCharges : false;
  const sensitive = useMemo(() => {
    if (!lease) return false;
    return (
      rentChanged ||
      chargesChanged ||
      form?.start_date !== lease.start_date ||
      (form?.end_date || null) !== (lease.end_date || null) ||
      form?.tenant_id !== lease.tenant_id ||
      form?.property_id !== lease.property_id
    );
  }, [form, lease, rentChanged, chargesChanged]);

  /** Validate a tenant/lot move for overlap. */
  const checkOverlap = async (): Promise<boolean> => {
    if (!lease) return true;
    if (form.property_id === lease.property_id) return true;
    const { data: actives } = await supabase
      .from("leases")
      .select("id, start_date, end_date")
      .eq("property_id", form.property_id)
      .eq("status", "active")
      .neq("id", lease.id);
    const start = form.start_date;
    const end = form.end_date || "9999-12-31";
    const overlap = (actives ?? []).some((other: any) => {
      const oStart = other.start_date;
      const oEnd = other.end_date || "9999-12-31";
      return oStart <= end && oEnd >= start;
    });
    if (overlap) {
      toast.error(t("leaseEdit.overlap"));
      return false;
    }
    return true;
  };

  const writeAudit = async (
    entries: { field: string; oldVal: any; newVal: any }[],
  ) => {
    if (!lease || entries.length === 0) return;
    const rows = entries.map((e) => ({
      entity_id: lease.entity_id,
      lease_id: lease.id,
      changed_by: user?.id ?? null,
      field_name: e.field,
      old_value: e.oldVal == null ? null : String(e.oldVal),
      new_value: e.newVal == null ? null : String(e.newVal),
    }));
    await supabase.from("lease_audit_log" as any).insert(rows);
  };

  const persistBaseUpdate = async (recompute: boolean) => {
    if (!lease) return false;
    if (!(await checkOverlap())) return false;

    const aidEnabled = !!form.housing_aid_enabled;
    const patch: any = {
      tenant_id: form.tenant_id,
      property_id: form.property_id,
      start_date: form.start_date,
      end_date: form.end_date || null,
      // rent / charges are handled separately if rentChanged via revision
      deposit: Number(form.deposit || 0),
      due_day: Math.min(28, Math.max(1, Number(form.due_day || 5))),
      frequency: form.frequency,
      status: form.status,
      notes: form.notes || null,
      reference: form.reference || null,
      housing_aid_enabled: aidEnabled,
      housing_aid_type: aidEnabled ? form.housing_aid_type || null : null,
      housing_aid_amount: aidEnabled ? Number(form.housing_aid_amount || 0) : 0,
      housing_aid_payee: aidEnabled ? form.housing_aid_payee || "landlord" : "landlord",
      housing_aid_start_date: aidEnabled ? form.housing_aid_start_date || null : null,
      housing_aid_end_date: aidEnabled ? form.housing_aid_end_date || null : null,
      housing_aid_mode: aidEnabled ? form.housing_aid_mode || "monthly" : "monthly",
    };

    // Track diff for audit
    const diffs: { field: string; oldVal: any; newVal: any }[] = [];
    const compare = (k: string, oldV: any, newV: any) => {
      if ((oldV ?? null) !== (newV ?? null)) diffs.push({ field: k, oldVal: oldV, newVal: newV });
    };
    compare("tenant_id", lease.tenant_id, patch.tenant_id);
    compare("property_id", lease.property_id, patch.property_id);
    compare("start_date", lease.start_date, patch.start_date);
    compare("end_date", lease.end_date, patch.end_date);
    compare("deposit", lease.deposit, patch.deposit);
    compare("due_day", lease.due_day, patch.due_day);
    compare("frequency", lease.frequency, patch.frequency);
    compare("status", lease.status, patch.status);
    compare("notes", lease.notes, patch.notes);
    compare("reference", lease.reference, patch.reference);
    compare("housing_aid_enabled", lease.housing_aid_enabled, patch.housing_aid_enabled);
    compare("housing_aid_type", lease.housing_aid_type, patch.housing_aid_type);
    compare("housing_aid_amount", lease.housing_aid_amount, patch.housing_aid_amount);
    compare("housing_aid_payee", lease.housing_aid_payee, patch.housing_aid_payee);
    compare("housing_aid_start_date", lease.housing_aid_start_date, patch.housing_aid_start_date);
    compare("housing_aid_end_date", lease.housing_aid_end_date, patch.housing_aid_end_date);
    compare("housing_aid_mode", lease.housing_aid_mode, patch.housing_aid_mode);

    const { error } = await supabase.from("leases").update(patch).eq("id", lease.id);
    if (error) {
      toast.error(error.message);
      return false;
    }
    await writeAudit(diffs);
    return true;
  };

  const applyRentRevision = async (chosenScope: RevisionScope, dateOverride?: string) => {
    if (!lease) return false;
    let effectiveDate: string;
    if (chosenScope === "all_history") {
      effectiveDate = lease.start_date;
    } else if (chosenScope === "from_date") {
      effectiveDate = dateOverride || scopeDate;
    } else {
      // future: first day of next month
      const d = new Date();
      effectiveDate = new Date(d.getFullYear(), d.getMonth() + 1, 1)
        .toISOString()
        .slice(0, 10);
    }

    // Insert revision row
    const { error: revErr } = await supabase.from("rent_revisions" as any).insert({
      entity_id: lease.entity_id,
      lease_id: lease.id,
      effective_date: effectiveDate,
      previous_rent: initialRent,
      new_rent: newRent,
      previous_charges: initialCharges,
      new_charges: newCharges,
      reason: revisionReason || null,
      created_by: user?.id ?? null,
    });
    if (revErr) {
      toast.error(revErr.message);
      return false;
    }

    // Always update lease.rent / lease.charges to the latest values so legacy
    // code paths that read directly from leases stay coherent.
    const { error: updErr } = await supabase
      .from("leases")
      .update({ rent: newRent, charges: newCharges })
      .eq("id", lease.id);
    if (updErr) {
      toast.error(updErr.message);
      return false;
    }

    await writeAudit([
      ...(rentChanged
        ? [{ field: "rent", oldVal: initialRent, newVal: newRent }]
        : []),
      ...(chargesChanged
        ? [{ field: "charges", oldVal: initialCharges, newVal: newCharges }]
        : []),
      {
        field: "rent_revision",
        oldVal: null,
        newVal: `effective ${effectiveDate} (${chosenScope})`,
      },
    ]);

    clearRevisionCache(lease.id);
    return true;
  };

  const handleSave = async (recompute: boolean) => {
    if (!lease || !form) return;
    setSaving(true);
    try {
      // 1. Apply revision first if rent/charges changed
      if (rentChanged || chargesChanged) {
        // Need user to choose scope first
        setScopeDialogOpen(true);
        setSaving(false);
        return;
      }
      const ok = await persistBaseUpdate(recompute);
      if (!ok) return;

      if (recompute) {
        const res = await generateLeaseHistory(lease.id);
        toast.success(
          t("leaseEdit.savedRecalc")
            .replace("{r}", String(res.createdReceipts))
            .replace("{n}", String(res.createdNotices))
            .replace("{p}", String(res.linkedPayments)),
        );
      } else {
        toast.success(t("leaseEdit.saved"));
      }
      navigate(-1);
    } finally {
      setSaving(false);
    }
  };

  const confirmRevisionScope = async () => {
    if (!lease) return;
    setScopeDialogOpen(false);
    setSaving(true);
    try {
      const ok1 = await applyRentRevision(scope);
      if (!ok1) return;
      const ok2 = await persistBaseUpdate(true);
      if (!ok2) return;
      const res = await generateLeaseHistory(lease.id);
      toast.success(
        t("leaseEdit.savedRecalc")
          .replace("{r}", String(res.createdReceipts))
          .replace("{n}", String(res.createdNotices))
          .replace("{p}", String(res.linkedPayments)),
      );
      navigate(-1);
    } finally {
      setSaving(false);
    }
  };

  if (loading || !lease || !form) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  const sectionCard = (title: React.ReactNode, body: React.ReactNode) => (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{body}</CardContent>
    </Card>
  );

  return (
    <div className="space-y-4 pb-32">
      <PageHeader title={t("leaseEdit.title")} back />

      {sensitive && (
        <div className="card-surface flex items-start gap-3 border-l-4 border-l-destructive p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-destructive" />
          <p>{t("leaseEdit.sensitive")}</p>
        </div>
      )}

      {/* SECTION 1 — Tenant & lot */}
      {sectionCard(
        t("leaseEdit.section.parties"),
        <>
          <div className="space-y-1.5">
            <Label>{t("leases.tenant")}</Label>
            <Select
              value={form.tenant_id}
              onValueChange={(v) => setForm({ ...form, tenant_id: v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tenants.map((tt) => (
                  <SelectItem key={tt.id} value={tt.id}>
                    {tt.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{t("leases.property")}</Label>
            <Select
              value={form.property_id}
              onValueChange={(v) => setForm({ ...form, property_id: v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {props.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </>,
      )}

      {/* SECTION 2 — Dates & status */}
      {sectionCard(
        t("leaseEdit.section.lease"),
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t("leases.start")}</Label>
              <Input
                type="date"
                value={form.start_date}
                onChange={(e) =>
                  setForm({ ...form, start_date: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("leases.endOptional")}</Label>
              <Input
                type="date"
                value={form.end_date}
                onChange={(e) => setForm({ ...form, end_date: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t("leases.frequency")}</Label>
              <Select
                value={form.frequency}
                onValueChange={(v) => setForm({ ...form, frequency: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="monthly">{t("leases.monthly")}</SelectItem>
                  <SelectItem value="weekly">{t("leases.weekly")}</SelectItem>
                  <SelectItem value="nightly">{t("leases.nightly")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t("common.status")}</Label>
              <Select
                value={form.status}
                onValueChange={(v) => setForm({ ...form, status: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">{t("common.active")}</SelectItem>
                  <SelectItem value="ended">{t("common.ended")}</SelectItem>
                  <SelectItem value="archived">{t("common.archived")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </>,
      )}

      {/* SECTION 3 — Financial */}
      {sectionCard(
        t("leaseEdit.section.financial"),
        <>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label>{t("leases.rent")}</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.rent}
                onChange={(e) => setForm({ ...form, rent: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("leases.charges")}</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.charges}
                onChange={(e) => setForm({ ...form, charges: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("leases.deposit")}</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.deposit}
                onChange={(e) => setForm({ ...form, deposit: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t("leaseEdit.dueDay")}</Label>
            <Input
              type="number"
              min={1}
              max={28}
              value={form.due_day}
              onChange={(e) => setForm({ ...form, due_day: e.target.value })}
            />
          </div>
        </>,
      )}

      {/* SECTION 3.b — Housing aid (APL / CAF) */}
      {sectionCard(
        <span className="flex items-center gap-2">
          <HandCoins className="h-4 w-4 text-primary" />
          {t("leaseEdit.section.housingAid")}
        </span>,
        <>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div className="space-y-0.5">
              <Label className="text-sm font-medium">
                {t("leaseEdit.aid.enabled")}
              </Label>
              <p className="text-xs text-muted-foreground">
                {t("leaseEdit.aid.enabledDesc")}
              </p>
            </div>
            <Switch
              checked={!!form.housing_aid_enabled}
              onCheckedChange={(v) =>
                setForm({ ...form, housing_aid_enabled: v })
              }
            />
          </div>

          {form.housing_aid_enabled && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>{t("leaseEdit.aid.type")}</Label>
                  <Select
                    value={form.housing_aid_type}
                    onValueChange={(v) =>
                      setForm({ ...form, housing_aid_type: v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="apl">{t("leaseEdit.aid.types.apl")}</SelectItem>
                      <SelectItem value="caf">{t("leaseEdit.aid.types.caf")}</SelectItem>
                      <SelectItem value="employer">{t("leaseEdit.aid.types.employer")}</SelectItem>
                      <SelectItem value="local">{t("leaseEdit.aid.types.local")}</SelectItem>
                      <SelectItem value="other">{t("leaseEdit.aid.types.other")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("leaseEdit.aid.amount")}</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.housing_aid_amount}
                    onChange={(e) =>
                      setForm({ ...form, housing_aid_amount: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>{t("leaseEdit.aid.payee")}</Label>
                <Select
                  value={form.housing_aid_payee}
                  onValueChange={(v) =>
                    setForm({ ...form, housing_aid_payee: v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="landlord">
                      {t("leaseEdit.aid.payeeLandlord")}
                    </SelectItem>
                    <SelectItem value="tenant">
                      {t("leaseEdit.aid.payeeTenant")}
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {form.housing_aid_payee === "landlord"
                    ? t("leaseEdit.aid.payeeLandlordHint")
                    : t("leaseEdit.aid.payeeTenantHint")}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>{t("leaseEdit.aid.startDate")}</Label>
                  <Input
                    type="date"
                    value={form.housing_aid_start_date}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        housing_aid_start_date: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("leaseEdit.aid.endDate")}</Label>
                  <Input
                    type="date"
                    value={form.housing_aid_end_date}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        housing_aid_end_date: e.target.value,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>{t("leaseEdit.aid.mode")}</Label>
                <Select
                  value={form.housing_aid_mode}
                  onValueChange={(v) =>
                    setForm({ ...form, housing_aid_mode: v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">
                      {t("leaseEdit.aid.modeMonthly")}
                    </SelectItem>
                    <SelectItem value="irregular">
                      {t("leaseEdit.aid.modeIrregular")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Premium summary card */}
              <div className="rounded-lg border-l-4 border-l-primary bg-primary/5 p-3">
                <div className="text-xs font-medium text-primary">
                  {t("leaseEdit.aid.summaryTitle")}
                </div>
                <div className="mt-1 text-sm">
                  {(form.housing_aid_type
                    ? t(`leaseEdit.aid.types.${form.housing_aid_type}`)
                    : "—")}{" "}
                  · {Number(form.housing_aid_amount || 0).toLocaleString("fr-FR")}{" "}
                  / {t("leaseEdit.aid.perMonth")}
                </div>
                <div className="text-xs text-muted-foreground">
                  {form.housing_aid_payee === "landlord"
                    ? t("leaseEdit.aid.payeeLandlord")
                    : t("leaseEdit.aid.payeeTenant")}
                  {form.housing_aid_start_date
                    ? ` · ${t("leaseEdit.aid.from")} ${form.housing_aid_start_date}`
                    : ""}
                </div>
              </div>
            </>
          )}
        </>,
      )}

      {/* SECTION 4 — Admin */}
      {sectionCard(
        t("leaseEdit.section.admin"),
        <>
          <div className="space-y-1.5">
            <Label>{t("leaseEdit.reference")}</Label>
            <Input
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
              placeholder="REF-2026-001"
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("common.note")}</Label>
            <Textarea
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
        </>,
      )}

      {/* SECTION 5 — Audit history */}
      {audit.length > 0 &&
        sectionCard(
          t("leaseEdit.section.history"),
          <ul className="space-y-2 text-sm">
            {audit.map((a) => (
              <li key={a.id} className="flex items-start gap-2">
                <HistoryIcon className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
                <div className="flex-1">
                  <span className="text-xs text-muted-foreground">
                    {new Date(a.created_at).toLocaleString()}
                  </span>{" "}
                  — <span className="font-medium">{a.field_name}</span>{" "}
                  <span className="text-muted-foreground">
                    {a.old_value ?? "—"} → {a.new_value ?? "—"}
                  </span>
                </div>
              </li>
            ))}
          </ul>,
        )}

      <StickyCta>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            variant="outline"
            className="flex-1 h-11 rounded-xl transition-all duration-200"
            onClick={() => navigate(-1)}
            disabled={saving}
          >
            {t("common.cancel")}
          </Button>
          <Button
            variant="secondary"
            className="flex-1 h-11 rounded-xl transition-all duration-200"
            onClick={() => handleSave(false)}
            disabled={saving}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : t("leaseEdit.save")}
          </Button>
          <Button
            className="flex-1 h-11 rounded-xl shadow-elevated transition-all duration-200"
            onClick={() => handleSave(true)}
            disabled={saving}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : t("leaseEdit.saveRecalc")}
          </Button>
        </div>
      </StickyCta>

      {/* Scope dialog */}
      <AlertDialog open={scopeDialogOpen} onOpenChange={setScopeDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("leaseEdit.scopeTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("leaseEdit.scopeDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <RadioGroup
            value={scope}
            onValueChange={(v) => setScope(v as RevisionScope)}
            className="space-y-2"
          >
            <label className="flex items-start gap-2 rounded-lg border p-3 cursor-pointer hover:bg-accent">
              <RadioGroupItem value="future" id="scope-future" className="mt-0.5" />
              <div className="text-sm">
                <div className="font-medium">{t("leaseEdit.scope.future")}</div>
                <div className="text-xs text-muted-foreground">
                  {t("leaseEdit.scope.futureDesc")}
                </div>
              </div>
            </label>
            <label className="flex items-start gap-2 rounded-lg border p-3 cursor-pointer hover:bg-accent">
              <RadioGroupItem value="from_date" id="scope-date" className="mt-0.5" />
              <div className="flex-1 text-sm">
                <div className="font-medium">{t("leaseEdit.scope.fromDate")}</div>
                <Input
                  type="date"
                  value={scopeDate}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    setScope("from_date");
                    setScopeDate(e.target.value);
                  }}
                  className="mt-1.5 h-8"
                />
              </div>
            </label>
            <label className="flex items-start gap-2 rounded-lg border p-3 cursor-pointer hover:bg-accent">
              <RadioGroupItem value="all_history" id="scope-all" className="mt-0.5" />
              <div className="text-sm">
                <div className="font-medium">{t("leaseEdit.scope.all")}</div>
                <div className="text-xs text-muted-foreground">
                  {t("leaseEdit.scope.allDesc")}
                </div>
              </div>
            </label>
          </RadioGroup>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("leaseEdit.revisionReason")}</Label>
            <Input
              value={revisionReason}
              onChange={(e) => setRevisionReason(e.target.value)}
              placeholder={t("leaseEdit.revisionReasonPh")}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmRevisionScope}>
              {t("leaseEdit.applyRevision")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

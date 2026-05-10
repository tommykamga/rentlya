/**
 * UX RULE — ONBOARDING WIZARD
 * 4 étapes : Entité → Bien → Locataire → Bail
 * Sauvegarde progressive. Chaque étape sauf la 1 est skippable.
 * Ne pas casser la création d'entité existante (Step 1 conserve la même logique).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useEntity } from "@/contexts/EntityContext";
import { COUNTRIES, currencyForCountry } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Building2, Loader2, Home, User, FileText, Check, ArrowRight, SkipForward, Sparkles } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import confetti from "canvas-confetti";
import type { country_code, currency_code, entity_type, lease_frequency, lease_status, property_type } from "@/types/db";
import { useTranslation } from "@/contexts/I18nContext";
import { track } from "@/lib/analytics/track";
import {
  ANALYTICS_SOURCES,
  analyticsCountryCode,
  analyticsEntityType,
  analyticsHasEmail,
  analyticsHasPhone,
  analyticsLeaseFrequency,
  analyticsPropertyType,
} from "@/lib/analytics/mappings";

type Step = 1 | 2 | 3 | 4 | 5;

export default function Onboarding() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { refresh, entities } = useEntity();
  const { t } = useTranslation();

  const steps = useMemo(
    () =>
      [
        { n: 1 as Step, label: t("onboarding.stepEntity"), icon: Building2 },
        { n: 2 as Step, label: t("onboarding.stepProperty"), icon: Home },
        { n: 3 as Step, label: t("onboarding.stepTenant"), icon: User },
        { n: 4 as Step, label: t("onboarding.stepLease"), icon: FileText },
      ] as const,
    [t],
  );

  const [step, setStep] = useState<Step>(1);
  const [loading, setLoading] = useState(false);
  const onboardingStartedRef = useRef(false);
  const leaseCreatedRef = useRef(false);

  // Progressive state — IDs accumulés pour chaîner les créations
  const [entityId, setEntityId] = useState<string | null>(null);
  const [propertyId, setPropertyId] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [entityCountry, setEntityCountry] = useState<country_code>("FR");
  const [entityCurrency, setEntityCurrency] = useState<currency_code>(() => currencyForCountry("FR"));
  const [propertyRent, setPropertyRent] = useState<string>("");

  // Step 1 — Entity
  const [eName, setEName] = useState("");
  const [eCountry, setECountry] = useState<country_code>("FR");

  useEffect(() => {
    setEntityCurrency(currencyForCountry(eCountry));
  }, [eCountry]);
  const [eType, setEType] = useState<entity_type>("individual");

  // Step 2 — Property (simplified)
  const [pName, setPName] = useState("");
  const [pCity, setPCity] = useState("");
  const [pAddress, setPAddress] = useState("");
  const [pType, setPType] = useState<property_type>("apartment");
  const [pRent, setPRent] = useState("");

  // Step 3 — Tenant (minimal)
  const [tName, setTName] = useState("");
  const [tPhone, setTPhone] = useState("");

  // Step 4 — Lease (minimal)
  const [lRent, setLRent] = useState("");
  const [lStart, setLStart] = useState(new Date().toISOString().slice(0, 10));

  // Pré-remplissage du loyer du bail depuis le bien
  useEffect(() => {
    if (step === 4 && !lRent && propertyRent) setLRent(propertyRent);
  }, [step, propertyRent, lRent]);

  /** onboarding.started — uniquement après une lecture serveur réussie (pas de page_view implicite). */
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const { error } = await supabase
        .from("entity_users")
        .select("entity_id")
        .eq("user_id", user.id)
        .limit(1);
      if (cancelled || error) return;
      if (onboardingStartedRef.current) return;
      onboardingStartedRef.current = true;
      await track("onboarding.started", { source: ANALYTICS_SOURCES.ONBOARDING_WIZARD });
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const finishOnboarding = async () => {
    try {
      await supabase.auth.updateUser({ data: { onboarding_completed: true } });
    } catch { /* noop */ }
  };

  const launchConfetti = () => {
    const end = Date.now() + 800;
    const colors = ["#6366f1", "#22c55e", "#f59e0b", "#ec4899"];
    (function frame() {
      confetti({ particleCount: 4, angle: 60, spread: 55, origin: { x: 0 }, colors });
      confetti({ particleCount: 4, angle: 120, spread: 55, origin: { x: 1 }, colors });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
  };

  // ---------- STEP 1 : Create Entity (logique existante préservée) ----------
  const submitEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const currency = currencyForCountry(eCountry);
    setLoading(true);
    const { data, error } = await supabase
      .from("entities")
      .insert({ name: eName, country: eCountry, currency, type: eType, owner_user_id: user.id })
      .select("id")
      .maybeSingle();
    setLoading(false);
    if (error || !data) {
      toast.error(error?.message ?? t("onboarding.toastGenericError"));
      return;
    }
    setEntityId(data.id);
    setEntityCountry(eCountry);
    setEntityCurrency(currency);
    toast.success(t("onboarding.toastEntityCreated", { name: eName }));
    await refresh();
    void track("entity.created", {
      entity_type: analyticsEntityType(eType),
      country_code: analyticsCountryCode(eCountry),
      source: ANALYTICS_SOURCES.ONBOARDING_WIZARD,
    });
    void track("onboarding.step_completed", {
      source: ANALYTICS_SOURCES.ONBOARDING_WIZARD,
      step: 1,
    });
    setStep(2);
  };

  // ---------- STEP 2 : Create Property (simplified) ----------
  const submitProperty = async () => {
    if (!entityId) return;
    if (!pName.trim() || !pCity.trim() || !pAddress.trim() || !pRent) {
      toast.error(t("onboarding.toastPropertyRequired"));
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from("properties")
      .insert({
        entity_id: entityId,
        name: pName.trim(),
        country: entityCountry,
        city: pCity.trim(),
        address: pAddress.trim(),
        type: pType,
        rent: Number(pRent),
        charges: 0,
        currency: entityCurrency,
        status: "vacant",
      })
      .select("id")
      .maybeSingle();
    setLoading(false);
    if (error || !data) {
      toast.error(error?.message ?? t("onboarding.toastGenericError"));
      return;
    }
    setPropertyId(data.id);
    setPropertyRent(pRent);
    toast.success(t("onboarding.toastPropertyAdded"));
    void track("property.created", {
      property_type: analyticsPropertyType(pType),
      country_code: analyticsCountryCode(entityCountry),
      source: ANALYTICS_SOURCES.ONBOARDING_WIZARD,
    });
    void track("onboarding.step_completed", {
      source: ANALYTICS_SOURCES.ONBOARDING_WIZARD,
      step: 2,
    });
    setStep(3);
  };

  // ---------- STEP 3 : Create Tenant (minimal) ----------
  const submitTenant = async () => {
    if (!entityId) return;
    if (!tName.trim()) {
      toast.error(t("onboarding.toastNameRequired"));
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from("tenants")
      .insert({
        entity_id: entityId,
        full_name: tName.trim(),
        phone: tPhone.trim() || null,
        country: entityCountry,
        property_id: propertyId,
      })
      .select("id")
      .maybeSingle();
    setLoading(false);
    if (error || !data) {
      toast.error(error?.message ?? t("onboarding.toastGenericError"));
      return;
    }
    setTenantId(data.id);
    toast.success(t("onboarding.toastTenantAdded"));
    void track("tenant.created", {
      country_code: analyticsCountryCode(entityCountry),
      source: ANALYTICS_SOURCES.ONBOARDING_WIZARD,
      has_phone: analyticsHasPhone(tPhone),
      has_email: analyticsHasEmail(null),
    });
    void track("onboarding.step_completed", {
      source: ANALYTICS_SOURCES.ONBOARDING_WIZARD,
      step: 3,
    });
    setStep(4);
  };

  // ---------- STEP 4 : Create Lease (minimal) ----------
  const submitLease = async () => {
    if (!entityId || !tenantId || !propertyId) {
      // Skipper si dépendances manquantes
      goToSuccess();
      return;
    }
    if (!lRent || !lStart) {
      toast.error(t("onboarding.toastRentDateRequired"));
      return;
    }
    setLoading(true);
    const { error } = await supabase.from("leases").insert({
      entity_id: entityId,
      tenant_id: tenantId,
      property_id: propertyId,
      start_date: lStart,
      end_date: null,
      rent: Number(lRent),
      charges: 0,
      deposit: 0,
      frequency: "monthly" as lease_frequency,
      status: "active" as lease_status,
    });
    if (!error && propertyId) {
      await supabase.from("properties").update({ status: "occupied" }).eq("id", propertyId);
    }
    setLoading(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    leaseCreatedRef.current = true;
    void track("lease.created", {
      lease_frequency: analyticsLeaseFrequency("monthly"),
      has_end_date: false,
      source: ANALYTICS_SOURCES.ONBOARDING_WIZARD,
    });
    void track("onboarding.step_completed", {
      source: ANALYTICS_SOURCES.ONBOARDING_WIZARD,
      step: 4,
    });
    toast.success(t("onboarding.toastLeaseCreated"));
    goToSuccess();
  };

  const goToSuccess = async () => {
    await finishOnboarding();
    await track("onboarding.completed", {
      source: ANALYTICS_SOURCES.ONBOARDING_WIZARD,
      had_property: !!propertyId,
      had_tenant: !!tenantId,
      had_lease: leaseCreatedRef.current,
    });
    setStep(5);
    setTimeout(launchConfetti, 200);
  };

  const skip = () => {
    if (step === 2 || step === 3 || step === 4) {
      // Si on skip avant d'avoir bien/locataire, on saute direct au succès
      if (step === 2 || step === 3) {
        goToSuccess();
        return;
      }
      goToSuccess();
    }
  };

  const finish = async () => {
    await refresh();
    navigate("/", { replace: true });
  };

  // Garde : si on a déjà une entité et qu'on revient ici, autoriser pour ajouter d'autres données — mais en général Onboarding est protégé par requireNoEntity
  const StepIcon = useMemo(() => steps.find((s) => s.n === step)?.icon ?? Building2, [step, steps]);

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-soft px-4 py-8">
      <div className="w-full max-w-md">
        {/* Header */}
        {step !== 5 && (
          <div className="mb-6 flex flex-col items-center">
            <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-primary shadow-elevated">
              <StepIcon className="h-6 w-6 text-primary-foreground" />
            </div>
            <h1 className="text-2xl font-bold">
              {step === 1 && t("onboarding.welcome")}
              {step === 2 && t("onboarding.step2Title")}
              {step === 3 && t("onboarding.step3Title")}
              {step === 4 && t("onboarding.step4Title")}
            </h1>
            <p className="mt-1 text-center text-sm text-muted-foreground">
              {step === 1 && t("onboarding.intro")}
              {step === 2 && t("onboarding.step2Hint")}
              {step === 3 && t("onboarding.step3Hint")}
              {step === 4 && t("onboarding.step4Hint")}
            </p>

            {/* Stepper */}
            <ol className="mt-5 flex w-full items-center justify-between gap-1 px-1">
              {steps.map((s, i) => {
                const done = step > s.n;
                const active = step === s.n;
                return (
                  <li key={s.n} className="flex flex-1 items-center gap-1">
                    <div className="flex flex-col items-center gap-1">
                      <span
                        className={`grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold transition ${
                          active
                            ? "bg-primary text-primary-foreground shadow-elevated"
                            : done
                              ? "bg-primary/20 text-primary"
                              : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {done ? <Check className="h-3.5 w-3.5" /> : s.n}
                      </span>
                      <span className={`text-[10px] ${active ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                        {s.label}
                      </span>
                    </div>
                    {i < steps.length - 1 && (
                      <span className={`mb-4 h-px flex-1 ${step > s.n ? "bg-primary/40" : "bg-border"}`} />
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {/* STEP 1 — ENTITY */}
        {step === 1 && (
          <form onSubmit={submitEntity} className="card-surface space-y-4 p-6">
            <div className="space-y-1.5">
              <Label htmlFor="ename">{t("onboarding.entityName")}</Label>
              <Input id="ename" placeholder={t("onboarding.entityPlaceholder")} value={eName} onChange={(e) => setEName(e.target.value)} required maxLength={120} />
            </div>
            <div className="space-y-1.5">
              <Label>{t("common.country")}</Label>
              <Select value={eCountry} onValueChange={(v) => setECountry(v as country_code)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {COUNTRIES.map((c) => (
                    <SelectItem key={c.code} value={c.code}>{c.flag} {c.name} • {c.currency}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t("common.type")}</Label>
              <Select value={eType} onValueChange={(v) => setEType(v as entity_type)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="individual">{t("onboarding.individual")}</SelectItem>
                  <SelectItem value="company">{t("onboarding.company")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" disabled={loading || !eName} className="w-full rounded-xl">
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ArrowRight className="mr-2 h-4 w-4" />}
              {t("onboarding.continue")}
            </Button>
          </form>
        )}

        {/* STEP 2 — PROPERTY (simplified) */}
        {step === 2 && (
          <div className="card-surface space-y-4 p-6">
            <div className="space-y-1.5">
              <Label>{t("onboarding.propertyName")}</Label>
              <Input placeholder={t("onboarding.propertyNamePh")} value={pName} onChange={(e) => setPName(e.target.value)} maxLength={120} />
            </div>
            <div className="space-y-1.5">
              <Label>{t("common.type")}</Label>
              <Select value={pType} onValueChange={(v) => setPType(v as property_type)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="apartment">{t("properties.types.apartment")}</SelectItem>
                  <SelectItem value="house">{t("properties.types.house")}</SelectItem>
                  <SelectItem value="room">{t("properties.types.room")}</SelectItem>
                  <SelectItem value="commercial">{t("properties.types.commercial")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t("onboarding.address")}</Label>
              <Input placeholder={t("onboarding.addressPh")} value={pAddress} onChange={(e) => setPAddress(e.target.value)} maxLength={250} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("onboarding.city")}</Label>
                <Input placeholder={t("onboarding.cityPh")} value={pCity} onChange={(e) => setPCity(e.target.value)} maxLength={120} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("onboarding.rentPerMonth", { currency: entityCurrency })}</Label>
                <Input type="number" min="0" step="0.01" inputMode="decimal" value={pRent} onChange={(e) => setPRent(e.target.value)} placeholder={t("onboarding.rentPlaceholder")} />
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <Button variant="ghost" className="flex-1 rounded-xl" onClick={skip} disabled={loading}>
                <SkipForward className="mr-2 h-4 w-4" /> {t("onboarding.skip")}
              </Button>
              <Button onClick={submitProperty} disabled={loading} className="flex-1 rounded-xl">
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ArrowRight className="mr-2 h-4 w-4" />}
                {t("onboarding.continue")}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 3 — TENANT (minimal) */}
        {step === 3 && (
          <div className="card-surface space-y-4 p-6">
            <div className="space-y-1.5">
              <Label>{t("onboarding.tenantFullName")}</Label>
              <Input placeholder={t("onboarding.tenantNamePh")} value={tName} onChange={(e) => setTName(e.target.value)} maxLength={120} />
            </div>
            <div className="space-y-1.5">
              <Label>{t("onboarding.phone")}</Label>
              <Input inputMode="tel" placeholder={t("onboarding.phonePh")} value={tPhone} onChange={(e) => setTPhone(e.target.value)} maxLength={40} />
            </div>
            <div className="flex gap-2 pt-2">
              <Button variant="ghost" className="flex-1 rounded-xl" onClick={skip} disabled={loading}>
                <SkipForward className="mr-2 h-4 w-4" /> {t("onboarding.skip")}
              </Button>
              <Button onClick={submitTenant} disabled={loading} className="flex-1 rounded-xl">
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ArrowRight className="mr-2 h-4 w-4" />}
                {t("onboarding.continue")}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4 — LEASE (minimal) */}
        {step === 4 && (
          <div className="card-surface space-y-4 p-6">
            {(!propertyId || !tenantId) && (
              <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
                {t("onboarding.leaseMissingDeps")}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("onboarding.leaseRentMonth")}</Label>
                <Input type="number" min="0" step="0.01" inputMode="decimal" value={lRent} onChange={(e) => setLRent(e.target.value)} placeholder={t("onboarding.rentPlaceholder")} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("onboarding.leaseStartDate")}</Label>
                <Input type="date" value={lStart} onChange={(e) => setLStart(e.target.value)} />
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <Button variant="ghost" className="flex-1 rounded-xl" onClick={skip} disabled={loading}>
                <SkipForward className="mr-2 h-4 w-4" /> {t("onboarding.skip")}
              </Button>
              <Button onClick={submitLease} disabled={loading || !propertyId || !tenantId} className="flex-1 rounded-xl">
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                {t("onboarding.finish")}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 5 — SUCCESS */}
        {step === 5 && (
          <div className="card-surface space-y-5 p-8 text-center">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-gradient-primary shadow-elevated">
              <Sparkles className="h-8 w-8 text-primary-foreground" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-2xl font-bold">{t("onboarding.successTitle")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("onboarding.successBody")}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-left text-xs">
              <Stat label={t("onboarding.statEntity")} ok={!!entityId} />
              <Stat label={t("onboarding.statProperty")} ok={!!propertyId} />
              <Stat label={t("onboarding.statTenant")} ok={!!tenantId} />
              <Stat label={t("onboarding.statLease")} ok={!!entityId && !!tenantId && !!propertyId} hint={t("onboarding.statOptional")} />
            </div>
            <Button onClick={finish} className="w-full rounded-xl">
              {t("onboarding.goDashboard")}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, ok, hint }: { label: string; ok: boolean; hint?: string }) {
  return (
    <div className={`flex items-center gap-2 rounded-lg border p-2.5 ${ok ? "border-primary/30 bg-primary-soft/40" : "border-border bg-muted/40"}`}>
      <div className={`grid h-5 w-5 place-items-center rounded-full ${ok ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
        {ok ? <Check className="h-3 w-3" /> : "—"}
      </div>
      <div className="min-w-0">
        <div className="truncate text-[11px] font-semibold">{label}</div>
        {hint && !ok && <div className="text-[10px] text-muted-foreground">{hint}</div>}
      </div>
    </div>
  );
}

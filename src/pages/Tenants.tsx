import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { sortedCountries, countryFlag, phonePlaceholder } from "@/lib/format";
import { Banknote, BellRing, FileText, Pencil, Users, Wallet } from "lucide-react";
import { ListPageSkeleton } from "@/components/skeletons/PageSkeletons";
import { toast } from "sonner";
import type { country_code } from "@/types/db";
import { useTranslation } from "@/contexts/I18nContext";
import { track } from "@/lib/analytics/track";
import {
  ANALYTICS_SOURCES,
  analyticsCountryCode,
  analyticsHasEmail,
  analyticsHasPhone,
} from "@/lib/analytics/mappings";

/**
 * UX RULE — QUICK ACTION
 * Toute action critique doit être accessible en ≤ 2 clics
 */

const emptyForm = (entityCountry: country_code | undefined) => ({
  id: "" as string,
  full_name: "",
  phone: "",
  email: "",
  country: (entityCountry ?? "FR") as country_code,
  property_id: "",
  entry_date: "",
  deposit: "0",
  is_former: false,
});

export default function Tenants() {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const canManage = currentEntity?.role === "owner" || currentEntity?.role === "manager";
  const [items, setItems] = useState<any[]>([]);
  const [props, setProps] = useState<any[]>([]);
  const [activeLeaseTenantIds, setActiveLeaseTenantIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"current" | "former">("current");
  const [form, setForm] = useState(emptyForm(currentEntity?.country));

  const countries = useMemo(() => sortedCountries(currentEntity?.country), [currentEntity?.country]);

  const load = async () => {
    if (!currentEntity) return;
    setLoading(true);
    const [{ data: tt }, { data: p }, { data: ls }] = await Promise.all([
      // Hide archived records from operational list; archived data remains available for audit.
      supabase
        .from("tenants")
        .select("*, properties(name)")
        .eq("entity_id", currentEntity.id)
        .is("archived_at", null)
        .order("created_at", { ascending: false }),
      supabase.from("properties").select("id,name").eq("entity_id", currentEntity.id).neq("status","archived"),
      supabase
        .from("leases")
        .select("tenant_id,status")
        .eq("entity_id", currentEntity.id)
        .eq("status", "active")
        .is("archived_at", null),
    ]);
    setItems(tt ?? []); setProps(p ?? []);
    setActiveLeaseTenantIds(new Set((ls ?? []).map((l: any) => l.tenant_id).filter(Boolean)));
    setLoading(false);
  };
  useEffect(() => { load(); }, [currentEntity?.id]);

  const openNew = () => {
    setForm(emptyForm(currentEntity?.country));
    setOpen(true);
  };

  const openEdit = (tt: any) => {
    setForm({
      id: tt.id,
      full_name: tt.full_name ?? "",
      phone: tt.phone ?? "",
      email: tt.email ?? "",
      country: (tt.country ?? currentEntity?.country ?? "FR") as country_code,
      property_id: tt.property_id ?? "",
      entry_date: tt.entry_date ?? "",
      deposit: String(tt.deposit ?? "0"),
      is_former: !!tt.is_former,
    });
    setOpen(true);
  };

  const save = async () => {
    if (!currentEntity || !form.full_name) return;
    const payload = {
      entity_id: currentEntity.id,
      full_name: form.full_name,
      phone: form.phone || null,
      email: form.email || null,
      country: (form.country || null) as country_code | null,
      property_id: form.property_id || null,
      entry_date: form.entry_date || null,
      deposit: Number(form.deposit || 0),
      is_former: form.is_former,
    };
    const { error } = form.id
      ? await supabase.from("tenants").update(payload).eq("id", form.id)
      : await supabase.from("tenants").insert(payload);
    if (error) return toast.error(error.message);
    if (!form.id) {
      void track("tenant.created", {
        country_code: analyticsCountryCode(form.country),
        source: ANALYTICS_SOURCES.TENANTS_PAGE,
        has_phone: analyticsHasPhone(form.phone),
        has_email: analyticsHasEmail(form.email),
      });
    }
    toast.success(
      form.id
        ? t("tenants.toastUpdated")
        : t("tenants.toastAdded", { name: form.full_name }),
    );
    setOpen(false);
    setForm(emptyForm(currentEntity?.country));
    load();
  };

  const visible = items.filter((tt) => tab === "current" ? !tt.is_former : tt.is_former);
  const currentCount = items.filter((tt) => !tt.is_former).length;
  const formerCount = items.filter((tt) => tt.is_former).length;

  const tenantEmptyChips = [
    { label: t("tenants.emptyChipRent"), Icon: Banknote },
    { label: t("tenants.emptyChipRemind"), Icon: BellRing },
    { label: t("tenants.emptyChipReceipt"), Icon: FileText },
  ] as const;

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("tenants.title")}
        back
        onAdd={canManage ? openNew : undefined}
        addButtonVariant={canManage ? "outline" : undefined}
      />
      <Tabs value={tab} onValueChange={(v)=>setTab(v as any)}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="current">
            {t("tenants.current")} ({currentCount})
          </TabsTrigger>
          <TabsTrigger value="former">
            {t("tenants.former")} ({formerCount})
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? <ListPageSkeleton rows={4} /> :
       visible.length === 0 ? (
         <EmptyState
           icon={Users}
           title={tab === "current" ? t("tenants.emptyCurrentTitle") : t("tenants.emptyFormerTitle")}
           description={tab === "current" ? t("tenants.emptyCurrentDesc") : t("tenants.emptyFormerDesc")}
           action={canManage && tab === "current" ? { label: t("tenants.emptyPrimaryCta"), onClick: openNew } : undefined}
           valueChips={[...tenantEmptyChips]}
         />
       ) :
       <ul className="space-y-2">
         {visible.map((tt) => {
           const hasActiveLease = activeLeaseTenantIds.has(tt.id);
           return (
           <li key={tt.id} className="card-surface flex items-center gap-3 p-4">
             <div className="grid h-10 w-10 place-items-center rounded-full bg-primary-soft text-primary font-semibold">{tt.full_name?.[0]}</div>
             <div className="min-w-0 flex-1">
               <div className="flex items-center gap-1.5 truncate font-semibold">{countryFlag(tt.country)} {tt.full_name}</div>
               <div className="text-xs text-muted-foreground">{tt.properties?.name ?? t("common.unassigned")} • {tt.phone ?? tt.email ?? ""}</div>
             </div>
             {canManage && !tt.is_former && (
               <TooltipProvider delayDuration={200}>
                 <Tooltip>
                   <TooltipTrigger asChild>
                     <span>
                       <Button
                         variant="ghost"
                         size="icon"
                         disabled={!hasActiveLease}
                         onClick={(e) => {
                           e.stopPropagation();
                           navigate(`/tenants/${tt.id}?pay=1`);
                         }}
                         aria-label={t("tenants.collectPayment")}
                       >
                         <Wallet className="h-4 w-4" />
                       </Button>
                     </span>
                   </TooltipTrigger>
                   <TooltipContent>
                     {hasActiveLease ? t("tenants.collectPayment") : t("tenants.noActiveLeaseShort")}
                   </TooltipContent>
                 </Tooltip>
               </TooltipProvider>
             )}
             {canManage && (
               <Button variant="ghost" size="icon" onClick={() => openEdit(tt)} aria-label={t("common.edit")}>
                 <Pencil className="h-4 w-4" />
               </Button>
             )}
           </li>
           );
         })}
       </ul>}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl max-h-[92vh] overflow-y-auto">
          <SheetHeader><SheetTitle>{form.id ? t("tenants.editTenant") : t("tenants.newTenant")}</SheetTitle></SheetHeader>
          <div className="space-y-3 py-4">
            <F label={t("auth.fullName")}><Input value={form.full_name} onChange={(e)=>setForm({...form, full_name: e.target.value})} maxLength={120}/></F>
            <div className="grid grid-cols-2 gap-3">
              <F label={t("common.country")}>
                <Select value={form.country} onValueChange={(v)=>setForm({...form, country: v as country_code})}>
                  <SelectTrigger><SelectValue/></SelectTrigger>
                  <SelectContent>{countries.map(c=> <SelectItem key={c.code} value={c.code}>{c.flag} {c.name}</SelectItem>)}</SelectContent>
                </Select>
              </F>
              <F label={t("common.phone")}>
                <Input value={form.phone} onChange={(e)=>setForm({...form, phone: e.target.value})} maxLength={40} placeholder={phonePlaceholder(form.country)} inputMode="tel"/>
              </F>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <F label={t("common.email")}><Input type="email" value={form.email} onChange={(e)=>setForm({...form, email: e.target.value})} maxLength={200}/></F>
              <F label={t("tenants.entryDate")}><Input type="date" value={form.entry_date} onChange={(e)=>setForm({...form, entry_date: e.target.value})}/></F>
            </div>
            <F label={t("tenants.property")}>
              <Select value={form.property_id} onValueChange={(v)=>setForm({...form, property_id: v})}>
                <SelectTrigger><SelectValue placeholder={t("common.optional")}/></SelectTrigger>
                <SelectContent>{props.map(p=> <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
              </Select>
            </F>
            <F label={t("tenants.deposit")}><Input type="number" min="0" step="0.01" value={form.deposit} onChange={(e)=>setForm({...form, deposit: e.target.value})}/></F>
            {form.id && (
              <F label={t("common.status")}>
                <Select value={form.is_former ? "former" : "current"} onValueChange={(v)=>setForm({...form, is_former: v === "former"})}>
                  <SelectTrigger><SelectValue/></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="current">{t("tenants.current")}</SelectItem>
                    <SelectItem value="former">{t("tenants.former")}</SelectItem>
                  </SelectContent>
                </Select>
              </F>
            )}
            <Button className="w-full rounded-xl" onClick={save}>{form.id ? t("common.save") : t("tenants.saveTenant")}</Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function F({ label, children }: any) { return <div className="space-y-1.5"><Label>{label}</Label>{children}</div>; }

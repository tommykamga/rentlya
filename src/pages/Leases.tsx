import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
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
import { formatMoney, resolveDisplayCurrency } from "@/lib/format";
import { Banknote, CalendarRange, FileText, Pencil } from "lucide-react";
import { ListPageSkeleton } from "@/components/skeletons/PageSkeletons";
import { toast } from "sonner";
import type { lease_frequency, lease_status } from "@/types/db";
import { useTranslation } from "@/contexts/I18nContext";
import { track } from "@/lib/analytics/track";
import {
  ANALYTICS_SOURCES,
  analyticsHasEndDate,
  analyticsLeaseFrequency,
} from "@/lib/analytics/mappings";

export default function Leases() {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const [items, setItems] = useState<any[]>([]);
  const [tenants, setTenants] = useState<any[]>([]);
  const [props, setProps] = useState<any[]>([]);
  const [tab, setTab] = useState<"active" | "ended" | "archived">("active");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<any>({
    tenant_id: "", property_id: "", start_date: "", end_date: "",
    rent: "", charges: "0", deposit: "0", frequency: "monthly" as lease_frequency,
  });

  const load = async () => {
    if (!currentEntity) return;
    setLoading(true);
    const [{ data: l }, { data: tt }, { data: p }] = await Promise.all([
      // Hide archived records from operational list; archived data remains available for audit.
      supabase
        .from("leases")
        .select("*, tenants(full_name), properties(name, currency)")
        .eq("entity_id", currentEntity.id)
        .is("archived_at", null)
        .order("start_date",{ascending:false}),
      supabase
        .from("tenants")
        .select("id,full_name")
        .eq("entity_id", currentEntity.id)
        .eq("is_former", false)
        .is("archived_at", null),
      supabase.from("properties").select("id,name,rent,charges,currency").eq("entity_id", currentEntity.id).neq("status","archived"),
    ]);
    setItems(l ?? []); setTenants(tt ?? []); setProps(p ?? []); setLoading(false);
  };
  useEffect(() => { load(); }, [currentEntity?.id]);

  const save = async () => {
    if (!currentEntity || !form.tenant_id || !form.property_id || !form.start_date || !form.rent) {
      return toast.error(t("leases.required"));
    }
    const { error } = await supabase.from("leases").insert({
      entity_id: currentEntity.id, tenant_id: form.tenant_id, property_id: form.property_id,
      start_date: form.start_date, end_date: form.end_date || null,
      rent: Number(form.rent), charges: Number(form.charges || 0), deposit: Number(form.deposit || 0),
      frequency: form.frequency, status: "active" as lease_status,
    });
    if (error) return toast.error(error.message);
    void track("lease.created", {
      lease_frequency: analyticsLeaseFrequency(form.frequency),
      has_end_date: analyticsHasEndDate(form.end_date),
      source: ANALYTICS_SOURCES.LEASES_PAGE,
    });
    await supabase.from("properties").update({ status: form.frequency === "nightly" ? "seasonal" : "occupied" }).eq("id", form.property_id);
    const monthly = Number(form.rent || 0) + Number(form.charges || 0);
    toast.success(
      monthly > 0
        ? t("leases.toastCreatedWithMonthly", {
            amount: formatMoney(monthly, currentEntity.currency),
          })
        : t("leases.created"),
    );
    setOpen(false); load();
    setForm({ tenant_id:"", property_id:"", start_date:"", end_date:"", rent:"", charges:"0", deposit:"0", frequency:"monthly" });
  };

  const endLease = async (l: any) => {
    await supabase.from("leases").update({ status: "ended", end_date: new Date().toISOString().slice(0,10) }).eq("id", l.id);
    await supabase.from("tenants").update({ is_former: true }).eq("id", l.tenant_id);
    await supabase.from("properties").update({ status: "vacant" }).eq("id", l.property_id);
    toast.success(t("leases.ended")); load();
  };

  const visible = items.filter((l) => l.status === tab);
  const activeCount = items.filter((l) => l.status === "active").length;
  const endedCount = items.filter((l) => l.status === "ended").length;
  const archivedCount = items.filter((l) => l.status === "archived").length;

  const leaseEmptyChips = [
    { label: t("leases.emptyChipSchedule"), Icon: CalendarRange },
    { label: t("leases.emptyChipPayments"), Icon: Banknote },
    { label: t("leases.emptyChipDocs"), Icon: FileText },
  ] as const;

  return (
    <div className="space-y-4">
      <PageHeader title={t("leases.title")} back onAdd={() => setOpen(true)} addButtonVariant="outline" />
      <Tabs value={tab} onValueChange={(v)=>setTab(v as any)}>
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="active">
            {t("leases.active")} ({activeCount})
          </TabsTrigger>
          <TabsTrigger value="ended">
            {t("leases.ended_tab")} ({endedCount})
          </TabsTrigger>
          <TabsTrigger value="archived">
            {t("leases.archived")} ({archivedCount})
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {loading ? <ListPageSkeleton rows={4} /> :
       visible.length === 0 ? (
         <EmptyState
           icon={FileText}
           title={
             tab === "active"
               ? t("leases.emptyActiveTitle")
               : tab === "ended"
                 ? t("leases.emptyEndedTitle")
                 : t("leases.emptyArchivedTitle")
           }
           description={
             tab === "active"
               ? t("leases.emptyActiveDesc")
               : tab === "ended"
                 ? t("leases.emptyEndedDesc")
                 : t("leases.emptyArchivedDesc")
           }
           action={tab === "active" ? { label: t("leases.emptyPrimaryCta"), onClick: () => setOpen(true) } : undefined}
           valueChips={[...leaseEmptyChips]}
         />
       ) :
       <ul className="space-y-2">
         {visible.map((l) => (
           <li key={l.id} className="card-surface p-4">
             <div className="flex items-start justify-between">
               <div>
                 <div className="font-semibold">{l.tenants?.full_name}</div>
                 <div className="text-xs text-muted-foreground">{l.properties?.name} • {t(`leases.${l.frequency}`)}</div>
                 <div className="mt-1 text-xs text-muted-foreground">{l.start_date} → {l.end_date ?? "—"}</div>
               </div>
               <div className="text-right">
                 <div className="font-bold">
                   {formatMoney(
                     Number(l.rent) + Number(l.charges),
                     resolveDisplayCurrency(l.properties?.currency, currentEntity.currency),
                   )}
                 </div>
                 <div className="mt-1 flex justify-end gap-1">
                   <Button asChild variant="ghost" size="sm" className="h-7 text-xs">
                     <Link to={`/leases/${l.id}/edit`}><Pencil className="mr-1 h-3 w-3" />{t("leases.edit")}</Link>
                   </Button>
                   {l.status === "active" && <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => endLease(l)}>{t("leases.endLease")}</Button>}
                 </div>
               </div>
             </div>
           </li>
         ))}
       </ul>}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl max-h-[92vh] overflow-y-auto">
          <SheetHeader><SheetTitle>{t("leases.newLease")}</SheetTitle></SheetHeader>
          <div className="space-y-3 py-4">
            <F label={t("leases.tenant")}>
              <Select value={form.tenant_id} onValueChange={(v)=>setForm({...form, tenant_id: v})}>
                <SelectTrigger><SelectValue placeholder={t("leases.selectTenant")}/></SelectTrigger>
                <SelectContent>{tenants.map(tt=> <SelectItem key={tt.id} value={tt.id}>{tt.full_name}</SelectItem>)}</SelectContent>
              </Select>
            </F>
            <F label={t("leases.property")}>
              <Select value={form.property_id} onValueChange={(v)=>{
                const pr = props.find(p=>p.id===v);
                setForm({...form, property_id: v, rent: pr?.rent ?? form.rent, charges: pr?.charges ?? form.charges});
              }}>
                <SelectTrigger><SelectValue placeholder={t("leases.selectProperty")}/></SelectTrigger>
                <SelectContent>{props.map(p=> <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
              </Select>
            </F>
            <div className="grid grid-cols-2 gap-3">
              <F label={t("leases.start")}><Input type="date" value={form.start_date} onChange={(e)=>setForm({...form, start_date: e.target.value})}/></F>
              <F label={t("leases.endOptional")}><Input type="date" value={form.end_date} onChange={(e)=>setForm({...form, end_date: e.target.value})}/></F>
            </div>
            <F label={t("leases.frequency")}>
              <Select value={form.frequency} onValueChange={(v)=>setForm({...form, frequency: v})}>
                <SelectTrigger><SelectValue/></SelectTrigger>
                <SelectContent>
                  <SelectItem value="monthly">{t("leases.monthly")}</SelectItem>
                  <SelectItem value="weekly">{t("leases.weekly")}</SelectItem>
                  <SelectItem value="nightly">{t("leases.nightly")}</SelectItem>
                </SelectContent>
              </Select>
            </F>
            <div className="grid grid-cols-3 gap-3">
              <F label={t("leases.rent")}><Input type="number" min="0" step="0.01" value={form.rent} onChange={(e)=>setForm({...form, rent: e.target.value})}/></F>
              <F label={t("leases.charges")}><Input type="number" min="0" step="0.01" value={form.charges} onChange={(e)=>setForm({...form, charges: e.target.value})}/></F>
              <F label={t("leases.deposit")}><Input type="number" min="0" step="0.01" value={form.deposit} onChange={(e)=>setForm({...form, deposit: e.target.value})}/></F>
            </div>
            <Button className="w-full rounded-xl" onClick={save}>{t("leases.saveLease")}</Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function F({ label, children }: any) { return <div className="space-y-1.5"><Label>{label}</Label>{children}</div>; }

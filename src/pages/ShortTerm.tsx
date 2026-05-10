import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CURRENCIES, formatMoney, FALLBACK_UI_CURRENCY } from "@/lib/format";
import { Loader2, BedDouble, CalendarDays, TrendingUp, Wallet } from "lucide-react";
import { toast } from "sonner";
import { differenceInDays } from "date-fns";
import { useTranslation } from "@/contexts/I18nContext";

export default function ShortTerm() {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const [items, setItems] = useState<any[]>([]);
  const [props, setProps] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<any>({
    property_id: "", guest_name: "", guest_contact: "",
    check_in: "", check_out: "", price_per_night: "", cleaning_fee: "0",
    platform: "", commission: "0", currency: currentEntity?.currency ?? FALLBACK_UI_CURRENCY, note: "",
  });

  const load = async () => {
    if (!currentEntity) return;
    setLoading(true);
    const [{ data: b }, { data: p }] = await Promise.all([
      supabase.from("seasonal_bookings").select("*, properties(name)").eq("entity_id", currentEntity.id).order("check_in", { ascending: false }),
      supabase.from("properties").select("id,name").eq("entity_id", currentEntity.id),
    ]);
    setItems(b ?? []); setProps(p ?? []); setLoading(false);
  };
  useEffect(() => { load(); }, [currentEntity?.id]);

  useEffect(() => {
    if (!currentEntity) return;
    setForm((f) => ({ ...f, currency: currentEntity.currency ?? FALLBACK_UI_CURRENCY }));
  }, [currentEntity?.id]);

  const save = async () => {
    if (!currentEntity || !form.property_id || !form.check_in || !form.check_out || !form.price_per_night) {
      return toast.error(t("shortTerm.required"));
    }
    const { error } = await supabase.from("seasonal_bookings").insert({
      entity_id: currentEntity.id, property_id: form.property_id,
      guest_name: form.guest_name, guest_contact: form.guest_contact || null,
      check_in: form.check_in, check_out: form.check_out,
      price_per_night: Number(form.price_per_night),
      cleaning_fee: Number(form.cleaning_fee || 0),
      platform: form.platform || null,
      commission: Number(form.commission || 0),
      currency: form.currency, note: form.note || null,
    });
    if (error) return toast.error(error.message);
    toast.success(t("shortTerm.added")); setOpen(false); load();
  };

  const shortTermChips = [
    { label: t("shortTerm.emptyChipCalendar"), Icon: CalendarDays },
    { label: t("shortTerm.emptyChipOccupancy"), Icon: TrendingUp },
    { label: t("shortTerm.emptyChipHospitality"), Icon: Wallet },
  ] as const;

  return (
    <div className="space-y-4">
      <PageHeader title={t("shortTerm.title")} back onAdd={() => setOpen(true)} addButtonVariant="outline" />
      {loading ? <Loader2 className="mx-auto mt-8 h-6 w-6 animate-spin text-primary"/> :
       items.length === 0 ? (
         <EmptyState
           className="max-w-xl"
           icon={BedDouble}
           title={t("shortTerm.emptyTitle")}
           description={t("shortTerm.emptyDesc")}
           action={{ label: t("shortTerm.emptyPrimaryCta"), onClick: () => setOpen(true) }}
           valueChips={[...shortTermChips]}
         />
       ) :
       <ul className="space-y-2">
         {items.map((b) => {
           const nights = b.nights ?? differenceInDays(new Date(b.check_out), new Date(b.check_in));
           const total = Number(b.price_per_night) * nights + Number(b.cleaning_fee) - Number(b.commission);
           return (
             <li key={b.id} className="card-surface p-4">
               <div className="flex justify-between">
                 <div>
                   <div className="font-semibold">{b.guest_name}</div>
                   <div className="text-xs text-muted-foreground">{b.properties?.name} • {b.platform ?? t("shortTerm.direct")}</div>
                   <div className="text-xs text-muted-foreground">{b.check_in} → {b.check_out} ({t("shortTerm.nights", { n: nights })})</div>
                 </div>
                 <div className="text-right">
                   <div className="font-bold">{formatMoney(total, b.currency)}</div>
                   <div className="text-[11px] text-muted-foreground">{t("shortTerm.net")}</div>
                 </div>
               </div>
             </li>
           );
         })}
       </ul>}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl max-h-[92vh] overflow-y-auto">
          <SheetHeader><SheetTitle>{t("shortTerm.newBooking")}</SheetTitle></SheetHeader>
          <div className="space-y-3 py-4">
            <F label={t("leases.property")}>
              <Select value={form.property_id} onValueChange={(v)=>setForm({...form, property_id: v})}>
                <SelectTrigger><SelectValue placeholder={t("common.select")}/></SelectTrigger>
                <SelectContent>{props.map(p=> <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
              </Select>
            </F>
            <div className="grid grid-cols-2 gap-3">
              <F label={t("shortTerm.guest")}><Input value={form.guest_name} onChange={(e)=>setForm({...form, guest_name: e.target.value})}/></F>
              <F label={t("shortTerm.contact")}><Input value={form.guest_contact} onChange={(e)=>setForm({...form, guest_contact: e.target.value})}/></F>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <F label={t("shortTerm.checkIn")}><Input type="date" value={form.check_in} onChange={(e)=>setForm({...form, check_in: e.target.value})}/></F>
              <F label={t("shortTerm.checkOut")}><Input type="date" value={form.check_out} onChange={(e)=>setForm({...form, check_out: e.target.value})}/></F>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <F label={t("shortTerm.pricePerNight")}><Input type="number" min="0" step="0.01" value={form.price_per_night} onChange={(e)=>setForm({...form, price_per_night: e.target.value})}/></F>
              <F label={t("shortTerm.cleaningFee")}><Input type="number" min="0" step="0.01" value={form.cleaning_fee} onChange={(e)=>setForm({...form, cleaning_fee: e.target.value})}/></F>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <F label={t("shortTerm.platform")}><Input placeholder="Airbnb..." value={form.platform} onChange={(e)=>setForm({...form, platform: e.target.value})}/></F>
              <F label={t("shortTerm.commission")}><Input type="number" min="0" step="0.01" value={form.commission} onChange={(e)=>setForm({...form, commission: e.target.value})}/></F>
              <F label={t("common.currency")}>
                <Select value={form.currency} onValueChange={(v)=>setForm({...form, currency: v})}>
                  <SelectTrigger><SelectValue/></SelectTrigger>
                  <SelectContent>{CURRENCIES.map(c=> <SelectItem key={c.code} value={c.code}>{c.code}</SelectItem>)}</SelectContent>
                </Select>
              </F>
            </div>
            <Button className="w-full rounded-xl" onClick={save}>{t("shortTerm.saveBooking")}</Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function F({ label, children }: any) { return <div className="space-y-1.5"><Label>{label}</Label>{children}</div>; }

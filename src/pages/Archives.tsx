import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Archive, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { formatMoney, countryFlag, resolveDisplayCurrency } from "@/lib/format";
import { useTranslation } from "@/contexts/I18nContext";

export default function Archives() {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const [tab, setTab] = useState<"properties" | "leases" | "tenants">("properties");
  const [data, setData] = useState<any>({ properties: [], leases: [], tenants: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentEntity) return;
    (async () => {
      setLoading(true);
      const [p, l, tt] = await Promise.all([
        supabase.from("properties").select("*").eq("entity_id", currentEntity.id).eq("status","archived"),
        supabase.from("leases").select("*, tenants(full_name), properties(name)").eq("entity_id", currentEntity.id).in("status",["ended","archived"]),
        supabase.from("tenants").select("*").eq("entity_id", currentEntity.id).eq("is_former", true),
      ]);
      setData({ properties: p.data ?? [], leases: l.data ?? [], tenants: tt.data ?? [] });
      setLoading(false);
    })();
  }, [currentEntity?.id]);

  const emptyTitle: Record<typeof tab, string> = {
    properties: t("archives.noneProperties"),
    leases: t("archives.noneLeases"),
    tenants: t("archives.noneTenants"),
  } as any;

  return (
    <div className="space-y-4">
      <PageHeader title={t("archives.title")} back />
      <Tabs value={tab} onValueChange={(v)=>setTab(v as any)}>
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="properties">{t("archives.properties")}</TabsTrigger>
          <TabsTrigger value="leases">{t("archives.leases")}</TabsTrigger>
          <TabsTrigger value="tenants">{t("archives.tenants")}</TabsTrigger>
        </TabsList>
      </Tabs>
      {loading ? <Loader2 className="mx-auto mt-8 h-6 w-6 animate-spin text-primary"/> :
       data[tab].length === 0 ? <EmptyState icon={Archive} title={emptyTitle[tab]}/> :
       <ul className="space-y-2">
         {tab === "properties" && data.properties.map((p: any) => (
           <li key={p.id}>
             <Link to={`/properties/${p.id}`} className="card-surface block p-4">
               <div className="font-semibold">{countryFlag(p.country)} {p.name}</div>
               <div className="text-xs text-muted-foreground">
                 {formatMoney(p.rent, resolveDisplayCurrency(p.currency, currentEntity?.currency))}
               </div>
             </Link>
           </li>
         ))}
         {tab === "leases" && data.leases.map((l: any) => (
           <li key={l.id} className="card-surface p-4">
             <div className="font-semibold">{l.tenants?.full_name}</div>
             <div className="text-xs text-muted-foreground">{l.properties?.name} • {l.start_date} → {l.end_date ?? "—"}</div>
           </li>
         ))}
         {tab === "tenants" && data.tenants.map((tt: any) => (
           <li key={tt.id} className="card-surface p-4">
             <div className="font-semibold">{tt.full_name}</div>
             <div className="text-xs text-muted-foreground">{tt.email ?? tt.phone ?? ""}</div>
           </li>
         ))}
       </ul>}
    </div>
  );
}

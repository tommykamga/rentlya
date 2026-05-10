import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { formatMoney, countryFlag, resolveDisplayCurrency } from "@/lib/format";
import { Archive, Banknote, Building2, CalendarRange, LayoutGrid, Percent, Sparkles, TrendingUp } from "lucide-react";
import { ListBlockSkeleton } from "@/components/skeletons/PageSkeletons";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { property_status } from "@/types/db";
import { useTranslation } from "@/contexts/I18nContext";
import { usePlan, openUpgrade, PLAN_LIMITS } from "@/lib/billing/usePlan";

type Prop = {
  id: string; name: string; city: string | null; country: any; type: any;
  rent: number; charges: number; currency: any; status: property_status;
  parent_property_id: string | null; subtype: string | null;
  surface_sqm: number | null;
};

export default function Properties() {
  const { currentEntity } = useEntity();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [items, setItems] = useState<Prop[]>([]);
  const [childCounts, setChildCounts] = useState<Record<string, number>>({});
  const [tab, setTab] = useState<"active" | "archived">("active");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentEntity) return;
    (async () => {
      setLoading(true);
      const { data } = await supabase.from("properties")
        .select("id,name,city,country,type,rent,charges,currency,status,parent_property_id,subtype,surface_sqm")
        .eq("entity_id", currentEntity.id)
        .order("created_at", { ascending: false });
      const list = (data ?? []) as Prop[];
      setItems(list);
      // Compte des enfants par parent
      const counts: Record<string, number> = {};
      list.forEach((p) => {
        if (p.parent_property_id) counts[p.parent_property_id] = (counts[p.parent_property_id] ?? 0) + 1;
      });
      setChildCounts(counts);
      setLoading(false);
    })();
  }, [currentEntity?.id]);

  const { isPro } = usePlan();
  const limit = PLAN_LIMITS.free.maxProperties;
  // Count root items (matches what user sees as "properties")
  const rootItems = items.filter((p) => !p.parent_property_id);
  const activeCount = rootItems.filter((p) => p.status !== "archived").length;
  const archivedCount = rootItems.filter((p) => p.status === "archived").length;
  const atLimit = !isPro && activeCount >= limit;
  const handleAdd = () => {
    if (atLimit) {
      openUpgrade("properties_limit");
      return;
    }
    navigate("/properties/new");
  };
  const visible = rootItems.filter((p) => tab === "active" ? p.status !== "archived" : p.status === "archived");

  const portfolioChips = [
    { label: t("properties.emptyChipRevenue"), Icon: Banknote },
    { label: t("properties.emptyChipPerformance"), Icon: TrendingUp },
    { label: t("properties.emptyChipDeadlines"), Icon: CalendarRange },
    { label: t("properties.emptyChipProfit"), Icon: Percent },
  ] as const;
  const archivedChips = [
    { label: t("properties.emptyArchivedChip1"), Icon: Archive },
    { label: t("properties.emptyArchivedChip2"), Icon: LayoutGrid },
  ] as const;

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("nav.properties")}
        subtitle={t("properties.totalCount", { count: items.length })}
        onAdd={handleAdd}
        addButtonVariant="outline"
      />
      {atLimit && (
        <button
          type="button"
          onClick={() => openUpgrade("properties_limit")}
          className="card-surface flex w-full items-center gap-3 p-3 text-left transition hover:border-primary/40"
        >
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{t("properties.proLimitTitle")}</div>
            <div className="text-[11px] text-muted-foreground">
              {t("properties.proLimitPlanHint", { limit })}
            </div>
          </div>
          <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">PRO</span>
        </button>
      )}
      <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="active">
            {t("properties.active")} ({activeCount})
          </TabsTrigger>
          <TabsTrigger value="archived">
            <Archive className="mr-1.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {t("properties.archived")} ({archivedCount})
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <ListBlockSkeleton rows={5} height={88} minHeight={300} />
      ) : visible.length === 0 ? (
        <EmptyState
          className="max-w-xl"
          icon={Building2}
          title={tab === "active" ? t("properties.emptyActiveTitle") : t("properties.emptyArchivedTitle")}
          description={tab === "active" ? t("properties.emptyActiveDesc") : t("properties.emptyArchivedDesc")}
          action={tab === "active" ? { label: t("properties.emptyPrimaryCta"), onClick: handleAdd } : undefined}
          valueChips={tab === "active" ? [...portfolioChips] : [...archivedChips]}
        />
      ) : (
        <ul className="space-y-3">
          {visible.map((p) => {
            const isParent = !!p.subtype || (childCounts[p.id] ?? 0) > 0;
            const lotsCount = childCounts[p.id] ?? 0;
            return (
              <li key={p.id}>
                <Link to={`/properties/${p.id}`} className="card-surface block p-4 transition hover:shadow-elevated">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span>{countryFlag(p.country)}</span>
                        <h3 className="truncate font-semibold">{p.name}</h3>
                        {isParent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-medium text-primary">
                            <LayoutGrid className="h-2.5 w-2.5" /> {lotsCount} {t("propertyForm.lotsTitle").toLowerCase()}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {isParent ? t(`propertyForm.subtypes.${p.subtype || "building"}`) : t(`properties.types.${p.type}`)}
                        {" • "}{p.city ?? "—"}
                        {!isParent && p.surface_sqm ? ` • ${p.surface_sqm} m²` : ""}
                      </p>
                    </div>
                    <StatusBadge status={p.status} />
                  </div>
                  {!isParent && (
                    <div className="mt-3 flex items-baseline justify-between">
                      <div>
                        <div className="text-base font-bold">
                          {formatMoney(
                            Number(p.rent) + Number(p.charges),
                            resolveDisplayCurrency(p.currency, currentEntity?.currency),
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground">{t("properties.rentCharges")}</div>
                      </div>
                    </div>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: property_status }) {
  const { t } = useTranslation();
  const map: Record<property_status, string> = {
    occupied: "bg-success/10 text-success",
    vacant: "bg-warning/10 text-warning",
    seasonal: "bg-primary/10 text-primary",
    archived: "bg-muted text-muted-foreground",
  };
  return <span className={`stat-pill ${map[status]}`}>{t(`properties.statuses.${status}`)}</span>;
}

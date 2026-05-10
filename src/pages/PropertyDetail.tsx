import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { formatMoney, countryFlag, countryName, resolveDisplayCurrency } from "@/lib/format";
import {
  Loader2, Archive, MapPin, Pencil, Plus, Ruler, BedDouble, Bath,
  Layers, Sparkles, Home, Car, Trees, Wind, ChefHat, Building2,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useTranslation } from "@/contexts/I18nContext";
import FinancialEngineCard from "@/components/FinancialEngineCard";

export default function PropertyDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const canManage = currentEntity?.role === "owner" || currentEntity?.role === "manager";
  const [p, setP] = useState<any>(null);
  const [leases, setLeases] = useState<any[]>([]);
  const [children, setChildren] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    const [{ data: prop }, { data: ls }, { data: kids }] = await Promise.all([
      supabase.from("properties").select("*").eq("id", id).maybeSingle(),
      supabase.from("leases").select("*, tenants(full_name)").eq("property_id", id).order("start_date", { ascending: false }),
      supabase.from("properties").select("id,name,type,rent,charges,currency,status,surface_sqm,rooms,bedrooms").eq("parent_property_id", id).order("name"),
    ]);
    setP(prop);
    setLeases(ls ?? []);
    setChildren(kids ?? []);
    setLoading(false);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  const archive = async () => {
    const { error } = await supabase.from("properties").update({ status: "archived" }).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success(t("properties.archived_done"));
    navigate("/properties");
  };
  const unarchive = async () => {
    const { error } = await supabase.from("properties").update({ status: "vacant" }).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success(t("properties.restored"));
    load();
  };

  if (loading) return <Loader2 className="mx-auto mt-12 h-6 w-6 animate-spin text-primary" />;
  if (!p) return <div className="p-6 text-center text-muted-foreground">{t("common.notFound")}</div>;

  const isParent = children.length > 0 || !!p.subtype;
  const pricePerSqm = p.rent && p.surface_sqm ? Number(p.rent) / Number(p.surface_sqm) : null;

  const equipments: { key: string; on: boolean; icon: any; label: string }[] = [
    { key: "furnished", on: !!p.furnished, icon: Home, label: t("propertyForm.eq.furnished") },
    { key: "parking", on: !!p.parking, icon: Car, label: t("propertyForm.eq.parking") },
    { key: "balcony", on: !!p.balcony, icon: Trees, label: t("propertyForm.eq.balcony") },
    { key: "air_conditioning", on: !!p.air_conditioning, icon: Wind, label: t("propertyForm.eq.ac") },
    { key: "equipped_kitchen", on: !!p.equipped_kitchen, icon: ChefHat, label: t("propertyForm.eq.equippedKitchen") },
  ];
  const activeEquipments = equipments.filter((e) => e.on);

  return (
    <div className="space-y-5 pb-24">
      <PageHeader
        title={p.name}
        subtitle={`${countryFlag(p.country)} ${countryName(p.country)}${p.neighborhood ? ` • ${p.neighborhood}` : ""}`}
        back
        right={canManage ? (
          <Button variant="ghost" size="icon" onClick={() => navigate(`/properties/${id}/edit`)} aria-label={t("common.edit")}>
            <Pencil className="h-4 w-4" />
          </Button>
        ) : undefined}
      />

      {/* Carte principale loyer */}
      {!isParent && (
        <div className="card-surface p-5">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">{t("properties.monthly")}</div>
          <div className="mt-1 text-2xl font-bold">
            {formatMoney(
              Number(p.rent) + Number(p.charges),
              resolveDisplayCurrency(p.currency, currentEntity?.currency),
            )}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {t("properties.rent")}{" "}
            {formatMoney(p.rent, resolveDisplayCurrency(p.currency, currentEntity?.currency))} • {t("properties.charges")}{" "}
            {formatMoney(p.charges, resolveDisplayCurrency(p.currency, currentEntity?.currency))}
          </div>
          {pricePerSqm !== null && (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary">
              <Sparkles className="h-3 w-3" />{" "}
              {formatMoney(pricePerSqm, resolveDisplayCurrency(p.currency, currentEntity?.currency))} / m²
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <span className="stat-pill bg-muted text-muted-foreground">{t(`properties.types.${p.type}`)}</span>
            <span className="stat-pill bg-primary-soft text-primary">{t(`properties.statuses.${p.status}`)}</span>
          </div>
        </div>
      )}

      {/* Localisation */}
      {(p.address || p.city) && (
        <div className="card-surface p-4">
          <div className="flex items-start gap-2 text-sm">
            <MapPin className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
            <div className="min-w-0">
              <div className="font-medium text-foreground">{[p.address, p.city].filter(Boolean).join(", ")}</div>
              {p.neighborhood && <div className="text-xs text-muted-foreground">{p.neighborhood}</div>}
            </div>
          </div>
        </div>
      )}

      {/* Caractéristiques */}
      {!isParent && (p.surface_sqm || p.rooms || p.bedrooms || p.bathrooms || p.floor != null) && (
        <section className="card-surface p-4">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("propertyForm.characteristics")}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {p.surface_sqm && <Stat icon={Ruler} value={`${p.surface_sqm} m²`} label={t("propertyForm.surface")} />}
            {p.rooms != null && <Stat icon={Layers} value={p.rooms} label={t("propertyForm.rooms")} />}
            {p.bedrooms != null && <Stat icon={BedDouble} value={p.bedrooms} label={t("propertyForm.bedrooms")} />}
            {p.bathrooms != null && <Stat icon={Bath} value={p.bathrooms} label={t("propertyForm.bathrooms")} />}
            {p.floor != null && <Stat icon={Building2} value={p.floor} label={t("propertyForm.floor")} />}
          </div>
        </section>
      )}

      {/* Équipements */}
      {!isParent && activeEquipments.length > 0 && (
        <section className="card-surface p-4">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("propertyForm.equipment")}</h2>
          <div className="flex flex-wrap gap-2">
            {activeEquipments.map((e) => (
              <span key={e.key} className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
                <e.icon className="h-3 w-3" /> {e.label}
              </span>
            ))}
          </div>
        </section>
      )}

      {p.notes && (
        <div className="card-surface p-4 text-sm text-foreground/80">{p.notes}</div>
      )}

      {/* Smart Financial Engine — lots only */}
      {!isParent && p.entity_id && (
        <>
          <FinancialEngineCard
            propertyId={p.id}
            entityId={p.entity_id}
            rent={Number(p.rent) || 0}
            charges={Number(p.charges) || 0}
            currency={resolveDisplayCurrency(p.currency, currentEntity?.currency)}
          />
          <Button
            variant="outline"
            className="w-full rounded-xl border-primary/30 bg-primary-soft text-primary hover:bg-primary/10"
            onClick={() => navigate(`/properties/${id}/performance`)}
          >
            <Sparkles className="mr-2 h-4 w-4" /> {t("perf.openCta")}
          </Button>
        </>
      )}

      {/* LOTS enfants */}
      {(isParent || children.length > 0) && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-muted-foreground">
              {t("propertyForm.lotsTitle")} <span className="text-xs">({children.length})</span>
            </h2>
            {canManage && (
              <Button size="sm" variant="outline" className="rounded-lg" onClick={() => navigate(`/properties/new?parent=${id}`)}>
                <Plus className="mr-1 h-3.5 w-3.5" /> {t("propertyForm.addLot")}
              </Button>
            )}
          </div>
          {children.length === 0 ? (
            <div className="card-surface p-4 text-sm text-muted-foreground">{t("propertyForm.noLots")}</div>
          ) : (
            <ul className="card-surface divide-y divide-border/60">
              {children.map((c) => (
                <li key={c.id}>
                  <Link to={`/properties/${c.id}`} className="flex items-center justify-between p-4 transition hover:bg-muted/30">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">{c.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {t(`properties.types.${c.type}`)}
                        {c.surface_sqm && ` • ${c.surface_sqm} m²`}
                        {c.rooms != null && ` • ${c.rooms} ${t("propertyForm.roomsShort")}`}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-semibold">
                        {formatMoney(
                          Number(c.rent) + Number(c.charges),
                          resolveDisplayCurrency(c.currency, currentEntity?.currency),
                        )}
                      </div>
                      <span className={`stat-pill text-[10px] ${c.status === "occupied" ? "bg-success/10 text-success" : c.status === "vacant" ? "bg-warning/10 text-warning" : "bg-muted text-muted-foreground"}`}>
                        {t(`properties.statuses.${c.status}`)}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Baux (lot uniquement) */}
      {!isParent && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{t("properties.leasesTitle")}</h2>
          {leases.length === 0 ? (
            <div className="card-surface p-4 text-sm text-muted-foreground">{t("properties.noLeases")}</div>
          ) : (
            <ul className="card-surface divide-y divide-border/60">
              {leases.map((l) => (
                <li key={l.id} className="flex items-center justify-between p-4">
                  <div>
                    <div className="text-sm font-semibold">{l.tenants?.full_name}</div>
                    <div className="text-xs text-muted-foreground">{l.start_date} → {l.end_date ?? "—"}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="stat-pill bg-muted text-foreground capitalize">{l.status}</span>
                    {canManage && (
                      <Button asChild variant="ghost" size="sm" className="h-7 px-2">
                        <Link to={`/leases/${l.id}/edit`}><Pencil className="h-3.5 w-3.5" /></Link>
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {canManage && (
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1 rounded-xl" onClick={() => navigate(`/properties/${id}/edit`)}>
            <Pencil className="mr-2 h-4 w-4" /> {t("common.edit")}
          </Button>
          {p.status === "archived" ? (
            <Button variant="outline" className="flex-1 rounded-xl" onClick={unarchive}>{t("common.restore")}</Button>
          ) : (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="flex-1 rounded-xl"><Archive className="mr-2 h-4 w-4" />{t("properties.archive")}</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("properties.archiveQ")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("properties.archiveDesc")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                  <AlertDialogAction onClick={archive}>{t("properties.archive")}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ icon: Icon, value, label }: { icon: any; value: any; label: string }) {
  return (
    <div className="rounded-lg border border-border/60 bg-background p-2.5 text-center">
      <Icon className="mx-auto mb-1 h-4 w-4 text-primary" />
      <div className="text-sm font-bold text-foreground">{value}</div>
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
    </div>
  );
}

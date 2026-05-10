import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import PageHeader from "@/components/PageHeader";
import PropertyForm, { emptyPropertyForm, validatePropertyForm, toPropertyPayload, type PropertyFormState } from "@/components/PropertyForm";
import { Button } from "@/components/ui/button";
import StickyCta from "@/components/StickyCta";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useTranslation } from "@/contexts/I18nContext";
import type { country_code, currency_code, property_status, property_type } from "@/types/db";
import type { Tables, TablesUpdate } from "@/integrations/supabase/types";

export default function PropertyEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<"lot" | "parent">("lot");
  const [form, setForm] = useState<PropertyFormState | null>(null);

  useEffect(() => {
    (async () => {
      if (!id) return;
      const { data, error } = await supabase.from("properties").select("*").eq("id", id).maybeSingle();
      if (error || !data) { toast.error(t("common.notFound")); navigate(-1); return; }

      const d = data as Tables<"properties">;
      // Détecte si c'est un bien parent : pas de loyer ET a des enfants OU subtype défini
      const { count: childrenCount } = await supabase
        .from("properties")
        .select("id", { count: "exact", head: true })
        .eq("parent_property_id", id);
      const isParent = (childrenCount ?? 0) > 0 || !!d.subtype;
      setMode(isParent ? "parent" : "lot");

      setForm(emptyPropertyForm({
        name: d.name ?? "",
        country: d.country as country_code,
        city: d.city ?? "",
        neighborhood: d.neighborhood ?? "",
        address: d.address ?? "",
        type: (d.type as property_type) ?? "apartment",
        subtype: d.subtype ?? "",
        global_status: d.global_status ?? "active",
        rent: String(d.rent ?? "0"),
        charges: String(d.charges ?? "0"),
        deposit: "0",
        currency: d.currency as currency_code,
        status: (d.status as property_status) ?? "vacant",
        surface_sqm: d.surface_sqm != null ? String(d.surface_sqm) : "",
        rooms: d.rooms != null ? String(d.rooms) : "",
        bedrooms: d.bedrooms != null ? String(d.bedrooms) : "",
        bathrooms: d.bathrooms != null ? String(d.bathrooms) : "",
        floor: d.floor != null ? String(d.floor) : "",
        furnished: !!d.furnished,
        parking: !!d.parking,
        balcony: !!d.balcony,
        air_conditioning: !!d.air_conditioning,
        equipped_kitchen: !!d.equipped_kitchen,
        notes: d.notes ?? "",
      }));
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || !id) return;
    const errKey = validatePropertyForm(form, mode);
    if (errKey) { toast.error(t(errKey)); return; }

    setSaving(true);
    const payload = toPropertyPayload(form);
    if (mode === "parent") {
      payload.rent = 0;
      payload.charges = 0;
      payload.surface_sqm = null;
      payload.rooms = null;
    }
    const { error } = await supabase
      .from("properties")
      .update(payload as TablesUpdate<"properties">)
      .eq("id", id);
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(t("common.saved"));
    navigate(`/properties/${id}`);
  };

  if (loading || !form) return <Loader2 className="mx-auto mt-12 h-6 w-6 animate-spin text-primary" />;

  return (
    <div className="space-y-4 pb-32">
      <PageHeader title={t("properties.editProperty")} back />
      <form onSubmit={onSubmit} className="space-y-4 pb-4" id="property-edit-form">
        <PropertyForm form={form} onChange={setForm} mode={mode} showStatus />
      </form>
      <StickyCta>
        <Button
          type="submit"
          form="property-edit-form"
          disabled={saving}
          className="w-full h-12 rounded-xl shadow-elevated transition-all duration-200"
        >
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t("common.save")}
        </Button>
      </StickyCta>
    </div>
  );
}

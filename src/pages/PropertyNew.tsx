import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import PropertyForm, { emptyPropertyForm, validatePropertyForm, toPropertyPayload } from "@/components/PropertyForm";
import { Button } from "@/components/ui/button";
import StickyCta from "@/components/StickyCta";
import { toast } from "sonner";
import { Loader2, Building2, LayoutGrid } from "lucide-react";
import { useTranslation } from "@/contexts/I18nContext";
import { track } from "@/lib/analytics/track";
import {
  ANALYTICS_SOURCES,
  analyticsCountryCode,
  analyticsPropertyType,
} from "@/lib/analytics/mappings";
import type { LucideIcon } from "lucide-react";
import type { country_code, currency_code } from "@/types/db";
import { FALLBACK_UI_CURRENCY } from "@/lib/format";
import type { TablesInsert } from "@/integrations/supabase/types";

export default function PropertyNew() {
  const { currentEntity } = useEntity();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const parentId = params.get("parent");

  const [mode, setMode] = useState<"lot" | "parent">(parentId ? "lot" : "lot");
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(() =>
    emptyPropertyForm({
      country: (currentEntity?.country ?? "FR") as country_code,
      currency: (currentEntity?.currency ?? FALLBACK_UI_CURRENCY) as currency_code,
    }),
  );

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentEntity) return;
    const errKey = validatePropertyForm(form, mode);
    if (errKey) { toast.error(t(errKey)); return; }

    setLoading(true);
    const payload = toPropertyPayload(form, {
      entity_id: currentEntity.id,
      parent_property_id: parentId ?? null,
    });

    // Bien parent : pas de loyer ni surface
    if (mode === "parent") {
      payload.rent = 0;
      payload.charges = 0;
      payload.surface_sqm = null;
      payload.rooms = null;
    }

    const { data, error } = await supabase
      .from("properties")
      .insert(payload as TablesInsert<"properties">)
      .select("id")
      .maybeSingle();
    setLoading(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    void track("property.created", {
      property_type: analyticsPropertyType(form.type),
      country_code: analyticsCountryCode(form.country),
      source: ANALYTICS_SOURCES.PROPERTY_NEW,
    });
    const incomeTxt = Number(form.rent || 0) > 0 ? ` — +${form.rent}/mois ajoutés` : "";
    toast.success(`${form.name || "Bien"} ajouté${incomeTxt}`);
    if (mode === "parent" && data?.id) {
      // Aller direct au détail pour ajouter des lots
      navigate(`/properties/${data.id}`);
    } else {
      navigate(parentId ? `/properties/${parentId}` : "/properties");
    }
  };

  return (
    <div className="space-y-4 pb-24">
      <PageHeader
        title={parentId ? t("propertyForm.addLotTitle") : t("properties.newProperty")}
        subtitle={parentId ? t("propertyForm.addLotSubtitle") : undefined}
        back
      />

      {!parentId && (
        <div className="grid grid-cols-2 gap-2">
          <ModeButton
            active={mode === "lot"}
            onClick={() => setMode("lot")}
            icon={Building2}
            label={t("propertyForm.modeLot")}
            hint={t("propertyForm.modeLotHint")}
          />
          <ModeButton
            active={mode === "parent"}
            onClick={() => setMode("parent")}
            icon={LayoutGrid}
            label={t("propertyForm.modeParent")}
            hint={t("propertyForm.modeParentHint")}
          />
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-4 pb-4" id="property-new-form">
        <PropertyForm form={form} onChange={setForm} mode={mode} showDeposit />
      </form>
      <StickyCta>
        <Button
          type="submit"
          form="property-new-form"
          disabled={loading}
          className="w-full h-12 rounded-xl shadow-elevated transition-all duration-200"
        >
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t("properties.saveProperty")}
        </Button>
      </StickyCta>
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  icon: Icon,
  label,
  hint,
}: {
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
  label: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border p-3 text-left transition ${active ? "border-primary bg-primary-soft" : "border-border bg-background hover:border-primary/40"}`}
    >
      <div className="flex items-center gap-2">
        <Icon className={`h-4 w-4 ${active ? "text-primary" : "text-muted-foreground"}`} />
        <span className="text-sm font-semibold">{label}</span>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>
    </button>
  );
}

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import { COUNTRIES } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import type { country_code, currency_code, entity_type } from "@/types/db";
import { useTranslation } from "@/contexts/I18nContext";
import { track } from "@/lib/analytics/track";
import {
  ANALYTICS_SOURCES,
  analyticsCountryCode,
  analyticsEntityType,
} from "@/lib/analytics/mappings";

export default function EntityNew() {
  const { user } = useAuth();
  const { refresh, setCurrentEntityId } = useEntity();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [country, setCountry] = useState<country_code>("FR");
  const [type, setType] = useState<entity_type>("individual");
  const [loading, setLoading] = useState(false);

  function entityErrorMessage(err: unknown): string {
    const e = err as { message?: string } | null;
    const msg = (e?.message ?? "").toLowerCase();
    if (msg.includes("entity_quota_exceeded")) {
      return "Limite d’entités atteinte pour votre plan actuel.";
    }
    return (e?.message as string) || "Impossible de créer l’entité. Réessayez dans un instant.";
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const currency = COUNTRIES.find(c=>c.code===country)!.currency as currency_code;
    setLoading(true);
    const { data, error } = await supabase.from("entities").insert({
      name, country, currency, type, owner_user_id: user.id,
    }).select().maybeSingle();
    setLoading(false);
    if (error) return toast.error(entityErrorMessage(error));
    void track("entity.created", {
      entity_type: analyticsEntityType(type),
      country_code: analyticsCountryCode(country),
      source: ANALYTICS_SOURCES.ENTITY_NEW,
    });
    toast.success(t("entities.created"));
    await refresh();
    if (data) setCurrentEntityId(data.id);
    navigate("/", { replace: true });
  };

  return (
    <div>
      <PageHeader title={t("entities.newEntity")} back />
      <form onSubmit={onSubmit} className="card-surface space-y-4 p-5">
        <div className="space-y-1.5"><Label>{t("entities.name")}</Label><Input value={name} onChange={(e)=>setName(e.target.value)} maxLength={120} required/></div>
        <div className="space-y-1.5"><Label>{t("common.country")}</Label>
          <Select value={country} onValueChange={(v)=>setCountry(v as country_code)}>
            <SelectTrigger><SelectValue/></SelectTrigger>
            <SelectContent>{COUNTRIES.map(c=> <SelectItem key={c.code} value={c.code}>{c.flag} {c.name} • {c.currency}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5"><Label>{t("common.type")}</Label>
          <Select value={type} onValueChange={(v)=>setType(v as entity_type)}>
            <SelectTrigger><SelectValue/></SelectTrigger>
            <SelectContent><SelectItem value="individual">{t("entities.individual")}</SelectItem><SelectItem value="company">{t("entities.company")}</SelectItem></SelectContent>
          </Select>
        </div>
        <Button type="submit" disabled={loading || !name} className="w-full rounded-xl">{t("entities.createEntity")}</Button>
      </form>
    </div>
  );
}

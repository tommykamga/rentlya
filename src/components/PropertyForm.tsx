import { useMemo } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { CURRENCIES, sortedCountries, formatMoney, FALLBACK_UI_CURRENCY } from "@/lib/format";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import {
  Building2, MapPin, Ruler, BedDouble, Bath, Layers, Wallet,
  Home, Sparkles, Wind, Car, Trees, ChefHat, Tag,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { country_code, currency_code, property_status, property_type } from "@/types/db";

export type PropertyFormState = {
  name: string;
  country: country_code;
  city: string;
  neighborhood: string;
  address: string;
  type: property_type;
  subtype: string;
  global_status: string;
  rent: string;
  charges: string;
  deposit: string;
  currency: currency_code;
  status: property_status;
  surface_sqm: string;
  rooms: string;
  bedrooms: string;
  bathrooms: string;
  floor: string;
  furnished: boolean;
  parking: boolean;
  balcony: boolean;
  air_conditioning: boolean;
  equipped_kitchen: boolean;
  notes: string;
};

export const emptyPropertyForm = (defaults?: Partial<PropertyFormState>): PropertyFormState => ({
  name: "",
  country: "FR",
  city: "",
  neighborhood: "",
  address: "",
  type: "apartment",
  subtype: "",
  global_status: "active",
  rent: "",
  charges: "0",
  deposit: "0",
  currency: FALLBACK_UI_CURRENCY,
  status: "vacant",
  surface_sqm: "",
  rooms: "",
  bedrooms: "",
  bathrooms: "",
  floor: "",
  furnished: false,
  parking: false,
  balcony: false,
  air_conditioning: false,
  equipped_kitchen: false,
  notes: "",
  ...defaults,
});

type Props = {
  form: PropertyFormState;
  onChange: (next: PropertyFormState) => void;
  /** Mode parent = bien immeuble/résidence sans loyer ; lot = unité locative */
  mode?: "lot" | "parent";
  /** Affiche aussi le statut + caution (typique édition) */
  showStatus?: boolean;
  showDeposit?: boolean;
};

export default function PropertyForm({ form, onChange, mode = "lot", showStatus = false, showDeposit = false }: Props) {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const set = <K extends keyof PropertyFormState>(k: K, v: PropertyFormState[K]) => onChange({ ...form, [k]: v });

  const pricePerSqm = useMemo(() => {
    const r = Number(form.rent || 0);
    const s = Number(form.surface_sqm || 0);
    if (!r || !s) return null;
    return r / s;
  }, [form.rent, form.surface_sqm]);

  const isParent = mode === "parent";

  return (
    <div className="space-y-4">
      {/* SECTION 1 — IDENTITÉ */}
      <Card icon={Building2} title={isParent ? t("propertyForm.identityParent") : t("propertyForm.identityLot")}>
        <Field label={isParent ? t("propertyForm.parentName") : t("propertyForm.lotName")} required>
          <Input
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            required
            maxLength={120}
            placeholder={isParent ? t("propertyForm.parentNamePh") : t("propertyForm.lotNamePh")}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("propertyForm.typeLabel")} required>
            {isParent ? (
              <Select value={form.subtype || "building"} onValueChange={(v) => set("subtype", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="building">{t("propertyForm.subtypes.building")}</SelectItem>
                  <SelectItem value="house">{t("propertyForm.subtypes.house")}</SelectItem>
                  <SelectItem value="residence">{t("propertyForm.subtypes.residence")}</SelectItem>
                  <SelectItem value="villa">{t("propertyForm.subtypes.villa")}</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <Select value={form.type} onValueChange={(v) => set("type", v as property_type)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="apartment">{t("properties.types.apartment")}</SelectItem>
                  <SelectItem value="house">{t("properties.types.house")}</SelectItem>
                  <SelectItem value="room">{t("properties.types.room")}</SelectItem>
                  <SelectItem value="commercial">{t("properties.types.commercial")}</SelectItem>
                </SelectContent>
              </Select>
            )}
          </Field>
          {isParent && (
            <Field label={t("propertyForm.globalStatus")}>
              <Select value={form.global_status || "active"} onValueChange={(v) => set("global_status", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">{t("propertyForm.globalStatuses.active")}</SelectItem>
                  <SelectItem value="construction">{t("propertyForm.globalStatuses.construction")}</SelectItem>
                  <SelectItem value="paused">{t("propertyForm.globalStatuses.paused")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          )}
          {!isParent && showStatus && (
            <Field label={t("common.status")}>
              <Select value={form.status} onValueChange={(v) => set("status", v as property_status)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="vacant">{t("properties.statuses.vacant")}</SelectItem>
                  <SelectItem value="occupied">{t("properties.statuses.occupied")}</SelectItem>
                  <SelectItem value="seasonal">{t("properties.statuses.seasonal")}</SelectItem>
                  <SelectItem value="archived">{t("properties.statuses.archived")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          )}
        </div>
      </Card>

      {/* SECTION 2 — LOCALISATION */}
      <Card icon={MapPin} title={t("propertyForm.location")}>
        <Field label={t("common.address")} required>
          <Input
            value={form.address}
            onChange={(e) => set("address", e.target.value)}
            required
            maxLength={250}
            placeholder={t("propertyForm.addressPh")}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("common.city")} required>
            <Input value={form.city} onChange={(e) => set("city", e.target.value)} required maxLength={120} placeholder={t("propertyForm.cityPh")} />
          </Field>
          <Field label={t("common.country")} required>
            <Select value={form.country} onValueChange={(v) => set("country", v as country_code)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{sortedCountries(currentEntity?.country).map((c) => <SelectItem key={c.code} value={c.code}>{c.flag} {c.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
        </div>
        <Field label={t("propertyForm.neighborhood")} hint={t("propertyForm.neighborhoodHint")}>
          <Input value={form.neighborhood} onChange={(e) => set("neighborhood", e.target.value)} maxLength={120} placeholder={t("propertyForm.neighborhoodPh")} />
        </Field>
      </Card>

      {!isParent && (
        <>
          {/* SECTION 3 — CARACTÉRISTIQUES */}
          <Card icon={Ruler} title={t("propertyForm.characteristics")}>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("propertyForm.surface")} icon="📐" required>
                <Input
                  type="number" min="0.1" step="0.01" inputMode="decimal"
                  value={form.surface_sqm}
                  onChange={(e) => set("surface_sqm", e.target.value)}
                  required
                  placeholder={t("propertyForm.surfacePh")}
                />
              </Field>
              <Field label={t("propertyForm.rooms")} icon="🚪" required>
                <Input
                  type="number" min="1" step="1" inputMode="numeric"
                  value={form.rooms}
                  onChange={(e) => set("rooms", e.target.value)}
                  required
                  placeholder="3"
                />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label={t("propertyForm.bedrooms")} icon="🛏️">
                <Input type="number" min="0" step="1" inputMode="numeric" value={form.bedrooms} onChange={(e) => set("bedrooms", e.target.value)} placeholder="2" />
              </Field>
              <Field label={t("propertyForm.bathrooms")} icon="🚿">
                <Input type="number" min="0" step="1" inputMode="numeric" value={form.bathrooms} onChange={(e) => set("bathrooms", e.target.value)} placeholder="1" />
              </Field>
              <Field label={t("propertyForm.floor")}>
                <Input type="number" step="1" inputMode="numeric" value={form.floor} onChange={(e) => set("floor", e.target.value)} placeholder="2" />
              </Field>
            </div>
          </Card>

          {/* SECTION 4 — LOCATIF */}
          <Card icon={Wallet} title={t("propertyForm.rental")}>
            <div className="grid grid-cols-2 gap-3">
              <Field label={`💰 ${t("propertyForm.rentMonthly")}`} required>
                <Input type="number" min="0" step="0.01" inputMode="decimal" value={form.rent} onChange={(e) => set("rent", e.target.value)} required placeholder="50000" />
              </Field>
              <Field label={t("common.currency")}>
                <Select value={form.currency} onValueChange={(v) => set("currency", v as currency_code)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c.code} value={c.code}>{c.code}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("propertyForm.chargesMonthly")}>
                <Input type="number" min="0" step="0.01" inputMode="decimal" value={form.charges} onChange={(e) => set("charges", e.target.value)} placeholder="0" />
              </Field>
              {showDeposit && (
                <Field label={t("propertyForm.deposit")}>
                  <Input type="number" min="0" step="0.01" inputMode="decimal" value={form.deposit} onChange={(e) => set("deposit", e.target.value)} placeholder="0" />
                </Field>
              )}
            </div>

            {/* Calcul auto loyer/m² */}
            <div className="rounded-xl border border-primary/20 bg-primary-soft/40 p-3">
              <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-primary">
                <Sparkles className="h-3.5 w-3.5" /> {t("propertyForm.pricePerSqm")}
              </div>
              <div className="mt-1 text-lg font-bold text-foreground">
                {pricePerSqm !== null
                  ? `${formatMoney(pricePerSqm, form.currency)} / m²`
                  : <span className="text-sm text-muted-foreground">{t("propertyForm.fillToCompute")}</span>}
              </div>
            </div>

            {showStatus && (
              <Field label={t("common.status")}>
                <Select value={form.status} onValueChange={(v) => set("status", v as property_status)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="vacant">{t("properties.statuses.vacant")}</SelectItem>
                    <SelectItem value="occupied">{t("properties.statuses.occupied")}</SelectItem>
                    <SelectItem value="seasonal">{t("properties.statuses.seasonal")}</SelectItem>
                    <SelectItem value="archived">{t("properties.statuses.archived")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            )}
          </Card>

          {/* SECTION 5 — EQUIPEMENTS */}
          <Card icon={Tag} title={t("propertyForm.equipment")}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <CheckboxRow icon={Home} label={t("propertyForm.eq.furnished")} checked={form.furnished} onChange={(v) => set("furnished", v)} />
              <CheckboxRow icon={Car} label={t("propertyForm.eq.parking")} checked={form.parking} onChange={(v) => set("parking", v)} />
              <CheckboxRow icon={Trees} label={t("propertyForm.eq.balcony")} checked={form.balcony} onChange={(v) => set("balcony", v)} />
              <CheckboxRow icon={Wind} label={t("propertyForm.eq.ac")} checked={form.air_conditioning} onChange={(v) => set("air_conditioning", v)} />
              <CheckboxRow icon={ChefHat} label={t("propertyForm.eq.equippedKitchen")} checked={form.equipped_kitchen} onChange={(v) => set("equipped_kitchen", v)} />
            </div>
          </Card>
        </>
      )}

      {/* SECTION 6 — NOTES */}
      <Card title={t("common.note")}>
        <Textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} maxLength={500} placeholder={t("propertyForm.notesPh")} rows={3} />
      </Card>
    </div>
  );
}

/* ---------------- Sub-components ---------------- */

function Card({
  icon: Icon,
  title,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card-surface space-y-3 p-4 sm:p-5">
      <header className="flex items-center gap-2">
        {Icon && <Icon className="h-4 w-4 text-primary" />}
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      </header>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Field({
  label, children, required, hint, icon,
}: { label: string; children: React.ReactNode; required?: boolean; hint?: string; icon?: string }) {
  return (
    <div className="space-y-1.5">
      <Label className="flex items-center gap-1.5 text-xs font-medium text-foreground/80">
        {icon && <span aria-hidden>{icon}</span>}
        <span>{label}</span>
        {required && <span className="text-destructive" aria-label="required">*</span>}
      </Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function CheckboxRow({
  icon: Icon,
  label,
  checked,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border/60 bg-background p-2.5 hover:border-primary/40">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(!!v)} />
      <Icon className="h-4 w-4 text-muted-foreground" />
      <span className="text-xs">{label}</span>
    </label>
  );
}

/** Validation côté client réutilisable */
export function validatePropertyForm(form: PropertyFormState, mode: "lot" | "parent" = "lot"): string | null {
  if (!form.name.trim()) return "errors.nameRequired";
  if (!form.address.trim() || !form.city.trim() || !form.country) return "errors.locationRequired";
  if (mode === "lot") {
    const surface = Number(form.surface_sqm);
    if (!surface || surface <= 0) return "errors.surfaceRequired";
    const rooms = Number(form.rooms);
    if (!rooms || rooms <= 0) return "errors.roomsRequired";
    const rent = Number(form.rent);
    if (!rent || rent <= 0) return "errors.rentRequired";
  }
  return null;
}

/** Mappe le state vers un payload Supabase (exclut deposit qui est sur leases) */
export function toPropertyPayload(form: PropertyFormState, extras: { entity_id?: string; parent_property_id?: string | null } = {}) {
  const num = (v: string) => (v === "" ? null : Number(v));
  return {
    ...(extras.entity_id ? { entity_id: extras.entity_id } : {}),
    ...(extras.parent_property_id !== undefined ? { parent_property_id: extras.parent_property_id } : {}),
    name: form.name.trim(),
    country: form.country,
    city: form.city.trim() || null,
    neighborhood: form.neighborhood.trim() || null,
    address: form.address.trim() || null,
    type: form.type,
    subtype: form.subtype || null,
    global_status: form.global_status || null,
    rent: Number(form.rent || 0),
    charges: Number(form.charges || 0),
    currency: form.currency,
    status: form.status,
    surface_sqm: num(form.surface_sqm),
    rooms: num(form.rooms),
    bedrooms: num(form.bedrooms),
    bathrooms: num(form.bathrooms),
    floor: num(form.floor),
    furnished: !!form.furnished,
    parking: !!form.parking,
    balcony: !!form.balcony,
    air_conditioning: !!form.air_conditioning,
    equipped_kitchen: !!form.equipped_kitchen,
    notes: form.notes.trim() || null,
  };
}

/**
 * UX RULE — COMMAND PALETTE
 * Doit permettre d'exécuter une action en < 3 secondes.
 * Raccourci global ⌘K / Ctrl+K. Recherche fuzzy locataires + biens + adresses.
 * Ne pas casser la navigation : actions = react-router uniquement.
 */
import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import type { Tables } from "@/integrations/supabase/types";
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput,
  CommandItem, CommandList, CommandSeparator, CommandShortcut,
} from "@/components/ui/command";
import {
  Home, Building2, Users, FileText, Plus, Wallet, LineChart,
  ClipboardList, Settings, Receipt, BellRing, AlertTriangle, MapPin, User, Files,
} from "lucide-react";

type SearchResult =
  | { kind: "tenant"; id: string; name: string; subtitle: string }
  | { kind: "property"; id: string; name: string; subtitle: string };

type EntitySearchResult = SearchResult;

type RouteItem = {
  label: string;
  to: string;
  keywords?: string;
};

type TenantSearchRow = Pick<Tables<"tenants">, "id" | "full_name" | "phone"> & {
  // `properties(name)` dans le select (join) — shape minimale pour l'UI.
  properties?: { name?: string | null } | null;
};

type PropertySearchRow = Pick<Tables<"properties">, "id" | "name" | "address" | "city">;

function asTenantSearchRows(data: unknown): TenantSearchRow[] {
  return Array.isArray(data) ? (data as TenantSearchRow[]) : [];
}

function asPropertySearchRows(data: unknown): PropertySearchRow[] {
  return Array.isArray(data) ? (data as PropertySearchRow[]) : [];
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCommandPalette() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return { open, setOpen };
}

export default function CommandPalette({
  open, onOpenChange,
}: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { currentEntity } = useEntity();
  const [items, setItems] = useState<EntitySearchResult[]>([]);
  const entityId = currentEntity?.id ?? null;

  // Fetch search index when palette opens
  useEffect(() => {
    if (!open || !entityId) return;
    let cancelled = false;
    (async () => {
      const [{ data: tt }, { data: pp }] = await Promise.all([
        supabase.from("tenants").select("id, full_name, phone, properties(name)")
          .eq("entity_id", entityId).limit(50),
        supabase.from("properties").select("id, name, address, city")
          .eq("entity_id", entityId).neq("status", "archived").limit(50),
      ]);
      if (cancelled) return;
      const tenantRows = asTenantSearchRows(tt);
      const propertyRows = asPropertySearchRows(pp);
      const tenants: EntitySearchResult[] = tenantRows.map((t) => ({
        kind: "tenant", id: t.id, name: t.full_name ?? "—",
        subtitle: [t.properties?.name ?? null, t.phone ?? null].filter(Boolean).join(" • "),
      }));
      const properties: EntitySearchResult[] = propertyRows.map((p) => ({
        kind: "property", id: p.id, name: p.name ?? "—",
        subtitle: [p.address ?? null, p.city ?? null].filter(Boolean).join(", "),
      }));
      setItems([...tenants, ...properties]);
    })();
    return () => { cancelled = true; };
  }, [open, entityId]);

  const go = useCallback((to: string) => {
    onOpenChange(false);
    setTimeout(() => navigate(to), 50);
  }, [navigate, onOpenChange]);

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder={t("commandPalette.placeholder")} />
      <CommandList>
        <CommandEmpty>{t("commandPalette.empty")}</CommandEmpty>

        {/* RÉSULTATS DE RECHERCHE — fuzzy via cmdk */}
        {items.some((i) => i.kind === "tenant") && (
          <CommandGroup heading={t("commandPalette.groupTenants")}>
            {items.filter((i) => i.kind === "tenant").map((i) => (
              <CommandItem
                key={`t-${i.id}`}
                value={`locataire ${i.name} ${i.subtitle}`}
                onSelect={() => go(`/tenants/${i.id}`)}
              >
                <User className="mr-2 h-4 w-4 text-primary" />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-sm">{i.name}</span>
                  {i.subtitle && <span className="truncate text-[11px] text-muted-foreground">{i.subtitle}</span>}
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {items.some((i) => i.kind === "property") && (
          <CommandGroup heading={t("commandPalette.groupProperties")}>
            {items.filter((i) => i.kind === "property").map((i) => (
              <CommandItem
                key={`p-${i.id}`}
                value={`bien ${i.name} ${i.subtitle}`}
                onSelect={() => go(`/properties/${i.id}`)}
              >
                <MapPin className="mr-2 h-4 w-4 text-primary" />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-sm">{i.name}</span>
                  {i.subtitle && <span className="truncate text-[11px] text-muted-foreground">{i.subtitle}</span>}
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {(items.length > 0) && <CommandSeparator />}

        {/* NAVIGATION */}
        <CommandGroup heading={t("commandPalette.groupNav")}>
          <CommandItem
            value={`${t("nav.home")} home today accueil dashboard`}
            onSelect={() => go("/")}
          >
            <Home className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.goTo", { label: t("nav.home") })}</span>
            <CommandShortcut>G T</CommandShortcut>
          </CommandItem>
          <CommandItem
            value={`${t("nav.properties")} properties biens`}
            onSelect={() => go("/properties")}
          >
            <Building2 className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.goTo", { label: t("nav.properties") })}</span>
            <CommandShortcut>G B</CommandShortcut>
          </CommandItem>
          <CommandItem
            value={`${t("nav.actions")} actions inbox alert centre`}
            onSelect={() => go("/alerts")}
          >
            <ClipboardList className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.goTo", { label: t("nav.actions") })}</span>
          </CommandItem>
          <CommandItem
            value={`${t("nav.finances")} finances`}
            onSelect={() => go("/finances")}
          >
            <LineChart className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.goTo", { label: t("nav.finances") })}</span>
          </CommandItem>
          <CommandItem
            value={`${t("nav.documents")} documents files`}
            onSelect={() => go("/documents")}
          >
            <Files className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.goTo", { label: t("nav.documents") })}</span>
          </CommandItem>
          <CommandItem
            value={`locataires tenants ${t("more.tenants")}`}
            onSelect={() => go("/tenants")}
          >
            <Users className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.goTo", { label: t("more.tenants") })}</span>
            <CommandShortcut>G L</CommandShortcut>
          </CommandItem>
          <CommandItem
            value={`baux leases ${t("more.leases")}`}
            onSelect={() => go("/leases")}
          >
            <FileText className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.goTo", { label: t("more.leases") })}</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        {/* ACTIONS RAPIDES — métier */}
        <CommandGroup heading={t("commandPalette.groupQuick")}>
          <CommandItem value="encaisser loyer paiement collect rent" onSelect={() => go("/tenants")}>
            <Wallet className="mr-2 h-4 w-4 text-primary" />
            <span>{t("commandPalette.collectRent")}</span>
          </CommandItem>
          <CommandItem value="retards impayes late" onSelect={() => go("/finances?filter=late")}>
            <AlertTriangle className="mr-2 h-4 w-4 text-destructive" />
            <span>{t("commandPalette.seeLate")}</span>
          </CommandItem>
          <CommandItem value="quittance receipt bulk" onSelect={() => go("/bulk-receipts")}>
            <Receipt className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.makeReceipt")}</span>
          </CommandItem>
          <CommandItem value="relance reminder" onSelect={() => go("/reminders")}>
            <BellRing className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.sendReminder")}</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        {/* CRÉATION */}
        <CommandGroup heading={t("commandPalette.groupCreate")}>
          <CommandItem value="nouveau bien property" onSelect={() => go("/properties/new")}>
            <Plus className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.addProperty")}</span>
          </CommandItem>
          <CommandItem value="nouveau locataire tenant" onSelect={() => go("/tenants")}>
            <Plus className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.addTenant")}</span>
          </CommandItem>
          <CommandItem value="nouveau bail lease" onSelect={() => go("/leases")}>
            <Plus className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.createLease")}</span>
          </CommandItem>
          <CommandItem value="nouvelle entite" onSelect={() => go("/entities/new")}>
            <Plus className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.addEntity")}</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading={t("commandPalette.groupSystem")}>
          <CommandItem onSelect={() => go("/settings")}>
            <Settings className="mr-2 h-4 w-4" />
            <span>{t("commandPalette.settings")}</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>

      {/* Footer hint */}
      <div className="flex items-center justify-between border-t border-border/60 bg-muted/40 px-3 py-2 text-[10px] text-muted-foreground">
        <div className="flex items-center gap-2">
          <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono">↑↓</kbd>
          <span>{t("commandPalette.footerNavigate")}</span>
          <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono">↵</kbd>
          <span>{t("commandPalette.footerRun")}</span>
        </div>
        <div className="flex items-center gap-2">
          <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono">⌘K</kbd>
          <span>{t("commandPalette.footerOpen")}</span>
          <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono">ESC</kbd>
          <span>{t("commandPalette.footerClose")}</span>
        </div>
      </div>
    </CommandDialog>
  );
}

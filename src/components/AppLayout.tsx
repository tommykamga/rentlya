import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { Home, Building2, ClipboardList, LineChart, User, ChevronDown, Bell, Trash2 } from "lucide-react";
import { useEntity, type Entity } from "@/contexts/EntityContext";
import { useAuth } from "@/contexts/AuthContext";
import { useEffect, useState } from "react";
import { useAlertCount } from "@/hooks/use-alert-count";
import rentlyaLogo from "@/assets/rentlya-logo.png";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { countryFlag } from "@/lib/format";
import { useTranslation } from "@/contexts/I18nContext";
import DeleteEntityDialog from "@/components/entities/DeleteEntityDialog";
import CommandPalette, { useCommandPalette } from "@/components/CommandPalette";
import TrialBadge from "@/components/billing/TrialBadge";

export default function AppLayout() {
  const { entities, currentEntity, setCurrentEntityId, loading } = useEntity();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { count: alertCount } = useAlertCount();
  const [toDelete, setToDelete] = useState<Entity | null>(null);
  const { open: cmdOpen, setOpen: setCmdOpen } = useCommandPalette();

  const tabs = [
    { to: "/", label: t("nav.home"), icon: Home, end: true },
    { to: "/properties", label: t("nav.properties"), icon: Building2 },
    { to: "/alerts", label: t("nav.actions"), icon: ClipboardList },
    { to: "/finances", label: t("nav.finances"), icon: LineChart },
    { to: "/more", label: t("nav.more"), icon: User },
  ];

  useEffect(() => {
    if (!loading && entities.length === 0) {
      navigate("/onboarding", { replace: true });
    }
  }, [loading, entities.length, navigate]);

  return (
    <div className="min-h-screen bg-background pb-24 bg-gradient-hero">
      <header className="sticky top-0 z-30 border-b border-border/40 bg-background/75 backdrop-blur-2xl">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-muted/60">
                <img src={rentlyaLogo} alt="RENTLYA" className="h-8 w-8 object-contain" />
                <div className="flex flex-col items-start leading-tight">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{t("nav.entity")}</span>
                  <span className="flex items-center gap-1 text-sm font-semibold text-foreground">
                    {currentEntity?.name ?? "—"}
                    <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                  </span>
                </div>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuLabel>{t("auth.switchEntity")}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {entities.map((e) => {
                const canDelete = e.role === "owner" && entities.length > 1;
                return (
                  <DropdownMenuItem
                    key={e.id}
                    onSelect={(ev) => ev.preventDefault()}
                    onClick={() => setCurrentEntityId(e.id)}
                    className="flex items-center gap-2 pr-1"
                  >
                    <span className="mr-1">{countryFlag(e.country)}</span>
                    <span className="flex-1 truncate">{e.name}</span>
                    <span className="text-[10px] uppercase text-muted-foreground">{e.role}</span>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={(ev) => { ev.stopPropagation(); setToDelete(e); }}
                        aria-label={t("entities.delete.action")}
                        className="ml-1 grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-danger/10 hover:text-danger transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </DropdownMenuItem>
                );
              })}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate("/entities/new")}>{t("auth.newEntity")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="flex items-center gap-1">
            <TrialBadge className="mr-1" />
            <button
              type="button"
              onClick={() => navigate("/alerts")}
              aria-label={t("nav.actions")}
              className="relative grid h-9 w-9 place-items-center rounded-full hover:bg-muted/60 transition"
            >
              <Bell className="h-4.5 w-4.5" />
              {alertCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[hsl(var(--danger))] px-1 text-[10px] font-bold text-[hsl(var(--danger-foreground))]">
                  {alertCount > 9 ? "9+" : alertCount}
                </span>
              )}
            </button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="rounded-full px-2">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-muted text-xs font-semibold">
                    {user?.email?.[0]?.toUpperCase()}
                  </span>
                </Button>
              </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="truncate">{user?.email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate("/settings")}>{t("auth.settings")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate("/contact")}>{t("auth.contactSupport")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={async () => { await signOut(); navigate("/auth"); }}>
                {t("auth.signout")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 sm:px-6 py-6 sm:py-8 animate-fade-in">
        <Outlet />
      </main>

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-border/40 bg-background/85 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-3xl items-stretch justify-around px-2 py-2">
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                `relative flex flex-1 flex-col items-center gap-1 rounded-2xl px-2 py-2 text-[11px] tracking-wide transition-all duration-200 ${
                  isActive
                    ? "text-primary bg-accent font-bold shadow-sm"
                    : "text-muted-foreground font-medium hover:text-foreground hover:bg-muted/50"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-8 rounded-full bg-primary" />
                  )}
                  <tab.icon className={`h-5 w-5 transition-transform ${isActive ? "stroke-[2.4] scale-110" : ""}`} />
                  <span>{tab.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <DeleteEntityDialog
        entity={toDelete}
        open={!!toDelete}
        onOpenChange={(o) => { if (!o) setToDelete(null); }}
      />

      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} />
    </div>
  );
}

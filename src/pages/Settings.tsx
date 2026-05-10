import PageHeader from "@/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation, type Lang } from "@/contexts/I18nContext";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { LogOut, Check } from "lucide-react";

export default function Settings() {
  const { user, signOut } = useAuth();
  const { currentEntity } = useEntity();
  const { t, lang, setLang } = useTranslation();
  const navigate = useNavigate();

  const langs: { code: Lang; label: string; flag: string }[] = [
    { code: "fr", label: t("settings.french"), flag: "🇫🇷" },
    { code: "en", label: t("settings.english"), flag: "🇺🇸" },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title={t("settings.title")} back />

      <div className="card-surface p-5">
        <div className="text-xs uppercase text-muted-foreground">{t("settings.account")}</div>
        <div className="mt-1 font-semibold">{user?.email}</div>
      </div>

      <div className="card-surface p-5">
        <div className="text-xs uppercase text-muted-foreground">{t("settings.currentEntity")}</div>
        <div className="mt-1 font-semibold">{currentEntity?.name}</div>
        <div className="text-xs text-muted-foreground capitalize">{currentEntity?.type} • {currentEntity?.currency}</div>
      </div>

      <section>
        <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("settings.language")}
        </h2>
        <ul className="card-surface divide-y divide-border/60 overflow-hidden">
          {langs.map((l) => {
            const active = lang === l.code;
            return (
              <li key={l.code}>
                <button
                  type="button"
                  onClick={() => setLang(l.code)}
                  className="flex w-full items-center gap-3 p-4 text-left transition hover:bg-muted/50"
                >
                  <span className="text-xl leading-none">{l.flag}</span>
                  <span className="flex-1 font-medium">{l.label}</span>
                  {active && (
                    <span className="grid h-6 w-6 place-items-center rounded-full bg-primary text-primary-foreground">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 px-1 text-xs text-muted-foreground">{t("settings.languageDesc")}</p>
      </section>

      <Button variant="outline" className="w-full rounded-xl" onClick={async () => { await signOut(); navigate("/auth"); }}>
        <LogOut className="mr-2 h-4 w-4" />{t("settings.signout")}
      </Button>
    </div>
  );
}

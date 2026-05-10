/**
 * UX RULE — TRIAL VISIBILITY
 * L'utilisateur en essai PRO doit toujours savoir qu'il est en essai
 * et combien de jours il lui reste, sans être harcelé.
 */
import { format } from "date-fns";
import { enUS, fr } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { usePlan, openUpgrade } from "@/lib/billing/usePlan";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/contexts/I18nContext";

type Props = {
  className?: string;
  /** Compact = pill icon-only on small screens. */
  compact?: boolean;
};

export default function TrialBadge({ className, compact = true }: Props) {
  const { lang, t } = useTranslation();
  const { isTrial, trial } = usePlan();
  if (!isTrial) return null;

  const dateLocale = lang === "fr" ? fr : enUS;
  const endDate =
    trial.endAt != null
      ? format(new Date(trial.endAt), lang === "fr" ? "d MMM yyyy" : "MMM d, yyyy", {
          locale: dateLocale,
        })
      : "";

  const shortLabel = t("trialBadge.shortLabel", { days: trial.daysLeft });
  const lineLabel = t("trialBadge.lineLabel", { days: trial.daysLeft });
  const fullLabel = t("trialBadge.titleHint", {
    days: trial.daysLeft,
    endDate: endDate || "—",
  });

  return (
    <button
      type="button"
      onClick={() => openUpgrade("advanced_feature")}
      title={fullLabel}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary transition hover:bg-primary/15",
        className,
      )}
    >
      <CalendarDays className="h-3 w-3 shrink-0 opacity-90" aria-hidden />
      <span className={compact ? "hidden sm:inline" : ""}>{lineLabel}</span>
      <span className={compact ? "sm:hidden" : "hidden"}>{shortLabel}</span>
    </button>
  );
}

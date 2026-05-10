/**
 * YoumbiaPartnerCard — premium native partner card (mobile-first).
 *
 * UX RULE — DISCRET & PREMIUM:
 * Doit ressembler à une recommandation partenaire utile, pas à une publicité.
 * Jamais affiché dans un parcours critique (paiement, quittance, PDF).
 */
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  YOUMBIA_PARTNER,
  shouldShowYoumbiaPartnerCard,
  type PartnerPlacement,
} from "@/lib/partners/partnerConfig";
import { trackPartnerClick } from "@/lib/partners/partnerTracking";
import { usePlan } from "@/lib/billing/usePlan";

export type YoumbiaVariant = "default" | "equip" | "performance" | "empty";

interface Props {
  placement?: PartnerPlacement;
  variant?: YoumbiaVariant;
  className?: string;
}

const VARIANT_COPY: Record<
  YoumbiaVariant,
  { title: string; description: string }
> = {
  default: {
    title: "Équipez vos biens facilement",
    description:
      "Trouvez meubles, électroménager et services locaux sur YOUMBIA.",
  },
  equip: {
    title: "Trouvez de quoi valoriser votre logement",
    description:
      "Mobilier, déco, électroménager ou petits services pour améliorer votre bien.",
  },
  performance: {
    title: "Améliorez la rentabilité de ce bien",
    description:
      "Un logement mieux équipé peut attirer plus vite les bons locataires.",
  },
  empty: {
    title: "Préparez votre premier bien",
    description: "Découvrez des équipements et services utiles sur YOUMBIA.",
  },
};

export default function YoumbiaPartnerCard({
  placement = "dashboard",
  variant = "default",
  className,
}: Props) {
  const { plan } = usePlan();

  if (!shouldShowYoumbiaPartnerCard({ placement, userPlan: plan })) {
    return null;
  }

  const copy = VARIANT_COPY[variant] ?? VARIANT_COPY.default;

  const handleClick = () => {
    trackPartnerClick({
      partner: "youmbia",
      placement,
      variant,
    });
    if (typeof window === "undefined") return;
    try {
      window.open(YOUMBIA_PARTNER.url, "_blank", "noopener,noreferrer");
    } catch {
      /* never crash on click */
    }
  };

  return (
    <aside
      data-partner="youmbia"
      data-partner-placement={placement}
      data-partner-variant={variant}
      aria-label="Recommandation partenaire YOUMBIA"
      className={[
        "relative overflow-hidden rounded-[20px] border border-slate-100 bg-white p-4",
        "shadow-[0_2px_12px_-4px_hsl(var(--foreground)/0.08)]",
        "transition-all duration-200 active:scale-[0.98] md:hover:shadow-md",
        className ?? "",
      ].join(" ")}
    >
      <div className="flex items-start gap-3">
        {/* Logo / fallback */}
        <div
          aria-hidden
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-base font-bold"
          style={{ backgroundColor: "#E8FFF1", color: "#16A34A" }}
        >
          Y
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
              style={{ backgroundColor: "#E8FFF1", color: "#16A34A" }}
            >
              {YOUMBIA_PARTNER.partnerLabel}
            </span>
            <span className="truncate text-[10px] text-muted-foreground">
              {YOUMBIA_PARTNER.partnerName}
            </span>
          </div>

          <h3 className="mt-1.5 text-sm font-semibold leading-snug text-foreground">
            {copy.title}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {copy.description}
          </p>
          <p className="mt-2 text-[11px] italic text-muted-foreground">
            Meubles, électroménager et services utiles pour vos biens.
          </p>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleClick}
            aria-label="Découvrir YOUMBIA"
            className="mt-3 h-9 gap-1.5 rounded-xl border-slate-200 px-3 text-xs font-medium"
          >
            Découvrir YOUMBIA
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </aside>
  );
}

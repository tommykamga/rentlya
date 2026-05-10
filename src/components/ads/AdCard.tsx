import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePlan } from "@/lib/billing/usePlan";
import {
  shouldShowAds,
  getAdCreative,
  type AdPlacement,
  type AdCreative,
} from "@/lib/ads/adConfig";

interface AdCardProps {
  placement: AdPlacement;
  /** Optional override creative; defaults to placement's mock. */
  creative?: AdCreative | null;
  className?: string;
}

/**
 * Premium, discreet sponsored card. Mobile-first, design-system aligned.
 * Renders nothing if ads are disabled, plan unknown, or user is PRO.
 */
export default function AdCard({ placement, creative, className }: AdCardProps) {
  const { plan } = usePlan();
  if (!shouldShowAds(plan)) return null;

  const c = creative ?? getAdCreative(placement);
  if (!c) return null;

  const handleClick = () => {
    if (c.href) {
      try {
        window.open(c.href, "_blank", "noopener,noreferrer");
      } catch {
        /* ignore */
      }
    }
    // Future: track impression/click via ads adapter.
  };

  return (
    <aside
      aria-label="Contenu sponsorisé"
      data-ad-placement={placement}
      className={[
        "card-surface relative overflow-hidden p-4",
        "border-dashed border-border/70",
        className ?? "",
      ].join(" ")}
    >
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
          <Sparkles className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Sponsorisé
            </span>
            <span className="truncate text-[10px] text-muted-foreground">
              Peut être utile pour votre gestion locative
            </span>
          </div>
          <h3 className="mt-1.5 truncate text-sm font-semibold">{c.title}</h3>
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
            {c.description}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleClick}
            className="mt-3 h-8 px-3 text-xs"
          >
            {c.cta}
          </Button>
        </div>
      </div>
    </aside>
  );
}

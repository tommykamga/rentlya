/**
 * UX RULE — SOCIAL PROOF
 * Petite preuve sociale, jamais agressive. Affichée près des moments
 * de décision (modal d'upgrade, blocs FREE) pour renforcer la crédibilité.
 */
import { Users, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";

const STATS = [
  { icon: Users, label: "Déjà utilisé par 1 000+ bailleurs" },
  { icon: TrendingUp, label: "90% récupèrent leurs loyers plus vite" },
] as const;

type Props = {
  className?: string;
  /** "compact" = single rotating line, "stack" = both stacked. */
  variant?: "compact" | "stack";
};

export default function SocialProof({ className, variant = "compact" }: Props) {
  if (variant === "stack") {
    return (
      <div className={cn("space-y-1.5", className)}>
        {STATS.map((s) => (
          <div
            key={s.label}
            className="flex items-center gap-2 text-[11px] font-medium text-muted-foreground"
          >
            <s.icon className="h-3 w-3 text-primary" />
            <span>{s.label}</span>
          </div>
        ))}
      </div>
    );
  }

  // Compact: pick one deterministically per page-load (no hydration mismatch).
  const pick = STATS[Math.floor(Date.now() / 60_000) % STATS.length];
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-muted-foreground",
        className,
      )}
    >
      <pick.icon className="h-3 w-3 text-primary" />
      <span>{pick.label}</span>
    </div>
  );
}

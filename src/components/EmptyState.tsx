import { Inbox, SearchX, PartyPopper, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type EmptyValueChip = { label: string; Icon: LucideIcon };

type Variant = "empty" | "filtered" | "success";

const variantPresets: Record<Variant, { icon: LucideIcon }> = {
  empty: { icon: Inbox },
  filtered: { icon: SearchX },
  success: { icon: PartyPopper },
};

export default function EmptyState({
  icon,
  title,
  description,
  action,
  variant = "empty",
  valueChips,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
  variant?: Variant;
  valueChips?: EmptyValueChip[];
  /** Classes additionnelles sur le conteneur (ex. max-w-xl). */
  className?: string;
}) {
  const Icon = icon ?? variantPresets[variant].icon;
  const iconWrapClass =
    variant === "success"
      ? "mb-4 grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400 sm:h-16 sm:w-16"
      : "mb-4 grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary sm:h-16 sm:w-16";
  return (
    <div
      className={cn(
        "card-surface mx-auto flex min-h-[240px] w-full max-w-lg flex-col items-center justify-center px-5 py-10 text-center animate-fade-in sm:min-h-[260px] sm:px-6 sm:py-12",
        className,
      )}
    >
      <div className={iconWrapClass}>
        <Icon className="h-7 w-7 sm:h-8 sm:w-8" />
      </div>
      <h3 className="max-w-md text-pretty text-lg font-semibold tracking-tight">{title}</h3>
      {description && (
        <p className="mt-2.5 max-w-md text-pretty text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
      {action && (
        <Button
          onClick={action.onClick}
          className="mt-6 min-h-[44px] w-full max-w-xs rounded-xl px-6 text-sm font-semibold shadow-md shadow-primary/15 transition-all duration-200 sm:w-auto sm:min-w-[200px]"
        >
          {action.label}
        </Button>
      )}
      {valueChips && valueChips.length > 0 && (
        <ul className="mt-6 flex max-w-md flex-wrap justify-center gap-1.5">
          {valueChips.map((chip, i) => (
            <li
              key={`${chip.label}-${i}`}
              className="inline-flex items-center gap-1 rounded-full border border-border/55 bg-muted/30 px-2.5 py-1 text-[10px] font-medium leading-none text-muted-foreground/90"
            >
              <chip.Icon className="h-3 w-3 shrink-0 opacity-65" aria-hidden />
              {chip.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

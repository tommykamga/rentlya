/**
 * UX RULE — SMART BUT SIMPLE
 * Une suggestion doit être immédiatement compréhensible et actionnable.
 */
import { Lightbulb, X, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Suggestion } from "@/lib/suggestions";

const TONE: Record<Suggestion["type"], { ring: string; bg: string; iconBg: string; iconText: string }> = {
  late_pattern: {
    ring: "ring-amber-200/70 dark:ring-amber-900/50",
    bg: "bg-gradient-to-br from-amber-50 to-amber-100/40 dark:from-amber-950/30 dark:to-amber-900/10",
    iconBg: "bg-amber-500/15",
    iconText: "text-amber-600 dark:text-amber-400",
  },
  high_risk: {
    ring: "ring-rose-200/70 dark:ring-rose-900/50",
    bg: "bg-gradient-to-br from-rose-50 to-rose-100/40 dark:from-rose-950/30 dark:to-rose-900/10",
    iconBg: "bg-rose-500/15",
    iconText: "text-rose-600 dark:text-rose-400",
  },
  receipt: {
    ring: "ring-indigo-200/70 dark:ring-indigo-900/50",
    bg: "bg-gradient-to-br from-indigo-50 to-violet-100/40 dark:from-indigo-950/30 dark:to-violet-900/10",
    iconBg: "bg-indigo-500/15",
    iconText: "text-indigo-600 dark:text-indigo-400",
  },
  performance: {
    ring: "ring-sky-200/70 dark:ring-sky-900/50",
    bg: "bg-gradient-to-br from-sky-50 to-sky-100/40 dark:from-sky-950/30 dark:to-sky-900/10",
    iconBg: "bg-sky-500/15",
    iconText: "text-sky-600 dark:text-sky-400",
  },
};

type Props = {
  suggestion: Suggestion;
  onAction: (s: Suggestion) => void;
  onDismiss: (s: Suggestion) => void;
};

export default function SuggestionCard({ suggestion, onAction, onDismiss }: Props) {
  const tone = TONE[suggestion.type];
  return (
    <li
      className={`relative overflow-hidden rounded-2xl border border-border/50 ring-1 p-4 ${tone.ring} ${tone.bg} animate-fade-in`}
      aria-label={`Suggestion : ${suggestion.title}`}
    >
      <button
        type="button"
        onClick={() => onDismiss(suggestion)}
        className="absolute right-2 top-2 rounded-md p-1 text-muted-foreground/70 transition-colors hover:bg-background/60 hover:text-foreground"
        aria-label="Ignorer cette suggestion"
      >
        <X className="h-3.5 w-3.5" />
      </button>
      <div className="flex items-start gap-3">
        <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl ${tone.iconBg} ${tone.iconText}`}>
          <Lightbulb className="h-4.5 w-4.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Suggestion</span>
          </div>
          <div className="mt-0.5 text-sm font-semibold leading-tight">{suggestion.title}</div>
          <p className="mt-1 text-xs text-muted-foreground">{suggestion.description}</p>
          <div className="mt-3">
            <Button size="sm" className="h-8 rounded-lg" onClick={() => onAction(suggestion)}>
              {suggestion.actionLabel}
              <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </li>
  );
}

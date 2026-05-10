import { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Sticky bottom CTA for mobile-first form pages.
 * Sits above the bottom navigation and respects the safe area.
 * Adds a soft top fade so content doesn't visually collide with the bar.
 */
export default function StickyCta({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "fixed inset-x-0 z-40 px-4 pointer-events-none",
        "bottom-[calc(5rem+env(safe-area-inset-bottom))]",
        className,
      )}
    >
      <div className="pointer-events-auto rounded-2xl bg-background/85 p-2 shadow-elevated backdrop-blur-md border border-border/60">
        {children}
      </div>
    </div>
  );
}

import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Reusable skeleton blocks that mimic real layouts.
 * Pure UI — no state, no business logic.
 */

export function HeaderSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-4 w-24" />
    </div>
  );
}

export function KpiGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className="h-20 rounded-xl" />
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 4, height = 64 }: { rows?: number; height?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="rounded-xl" style={{ height }} />
      ))}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-5 animate-fade-in">
      <HeaderSkeleton />
      <Skeleton className="h-28 w-full rounded-2xl" />
      <KpiGridSkeleton count={6} />
      <Skeleton className="h-56 w-full rounded-2xl" />
      <ListSkeleton rows={3} />
    </div>
  );
}

export function ListPageSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-4 animate-fade-in">
      <HeaderSkeleton />
      <ListSkeleton rows={rows} height={72} />
    </div>
  );
}

/** Liste seule (sans header) — sous un `PageHeader` déjà rendu ; évite le double squelette titre. */
export function ListBlockSkeleton({
  rows = 5,
  height = 72,
  className,
  minHeight = 260,
}: {
  rows?: number;
  height?: number;
  className?: string;
  minHeight?: number;
}) {
  return (
    <div
      className={cn("animate-fade-in", className)}
      style={{ minHeight }}
    >
      <ListSkeleton rows={rows} height={height} />
    </div>
  );
}

export function PerformanceSkeleton() {
  return (
    <div className="space-y-5 animate-fade-in">
      <HeaderSkeleton />
      <Skeleton className="h-32 w-full rounded-2xl" />
      <KpiGridSkeleton count={4} />
      <Skeleton className="h-44 w-full rounded-2xl" />
      <ListSkeleton rows={3} />
    </div>
  );
}

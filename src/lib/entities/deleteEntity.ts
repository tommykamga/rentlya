import { supabase } from "@/integrations/supabase/client";

/**
 * Tables that count as "blocking" dependencies for an entity deletion.
 * If any contains rows for the entity, deletion is refused — the user must
 * archive/delete those rows first to avoid silent cascading data loss.
 */
const BLOCKING_TABLES = [
  "properties",
  "leases",
  "tenants",
  "payments",
  "expenses",
  "documents",
  "receipts",
] as const;

export type BlockingCounts = Partial<Record<(typeof BLOCKING_TABLES)[number], number>>;

export type DeleteEntityResult =
  | { ok: true }
  | { ok: false; reason: "not_owner" | "last_entity" | "has_dependencies" | "unknown"; counts?: BlockingCounts; message?: string };

/** Quick read of how many blocking rows exist per table for a given entity. */
export async function getEntityDependencyCounts(entityId: string): Promise<BlockingCounts> {
  const counts: BlockingCounts = {};
  await Promise.all(
    BLOCKING_TABLES.map(async (table) => {
      const { count } = await supabase
        .from(table)
        .select("id", { count: "exact", head: true })
        .eq("entity_id", entityId);
      if (count && count > 0) counts[table] = count;
    }),
  );
  return counts;
}

export function hasBlockingDependencies(counts: BlockingCounts): boolean {
  return Object.values(counts).some((n) => (n ?? 0) > 0);
}

interface DeleteOptions {
  entityId: string;
  userId: string;
  /** Total entities the user has access to — used to refuse deleting the last one. */
  totalEntitiesForUser: number;
  /** Pre-checked owner role on the entity. */
  isOwner: boolean;
}

/**
 * Safely delete an entity.
 * - Refuses if user is not OWNER.
 * - Refuses if it would leave the user with zero entities.
 * - Refuses if blocking dependencies exist (no silent cascade).
 * - Cleans up entity_users membership before removing the entity itself.
 *
 * Returns a structured result so the UI can show a precise message.
 */
export async function deleteEntity(opts: DeleteOptions): Promise<DeleteEntityResult> {
  const { entityId, totalEntitiesForUser, isOwner, userId } = opts;

  if (!isOwner) return { ok: false, reason: "not_owner" };
  if (totalEntitiesForUser <= 1) return { ok: false, reason: "last_entity" };

  // Re-check dependencies server-side right before deletion (avoid race).
  const counts = await getEntityDependencyCounts(entityId);
  if (hasBlockingDependencies(counts)) {
    return { ok: false, reason: "has_dependencies", counts };
  }

  // Soft-delete foundation: archive the entity instead of hard deleting it.
  const { error: archErr } = await supabase
    .from("entities")
    .update({ archived_at: new Date().toISOString(), archived_by: userId } as never)
    .eq("id", entityId);
  if (archErr) return { ok: false, reason: "unknown", message: archErr.message };

  // Remove memberships so it disappears from the user's entity list.
  const { error: memErr } = await supabase.from("entity_users").delete().eq("entity_id", entityId);
  if (memErr) return { ok: false, reason: "unknown", message: memErr.message };

  return { ok: true };
}

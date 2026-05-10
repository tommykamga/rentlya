export function getFriendlyErrorMessage(error: unknown): string {
  const e = error as { code?: string; message?: string } | null;
  const code = e?.code ?? null;
  const msgRaw = e?.message ?? (error instanceof Error ? error.message : "");
  const msg = String(msgRaw ?? "").toLowerCase();

  // Quotas (server-side triggers)
  if (msg.includes("quota_exceeded") || msg.includes("plan_quota_exceeded")) {
    return "Limite atteinte pour votre plan actuel.";
  }

  // RLS / permissions
  if (code === "42501" || msg.includes("row level security") || msg.includes("permission denied")) {
    return "Vous n’avez pas les droits pour effectuer cette action.";
  }

  // Duplicate / unique violation
  if (code === "23505" || msg.includes("duplicate") || msg.includes("unique")) {
    return "Cet élément existe déjà.";
  }

  // Invalid input / not found
  if (code === "22P02" || msg.includes("invalid") || msg.includes("not found") || msg.includes("does not exist")) {
    return "Données invalides ou introuvables.";
  }

  return "Une erreur est survenue. Réessayez dans un instant.";
}


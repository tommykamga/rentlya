// Client helpers for the rent-reminder system.
// Talks to the `send-rent-reminders` edge function (manual mode) and
// reads/writes `reminder_settings` + `reminder_logs`.
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type ReminderLevel = 1 | 2 | 3 | 4 | 5;
export type ReminderChannel = "email" | "whatsapp" | "in_app";
export type ReminderStatus = "sent" | "failed" | "skipped";

export type ReminderSettings = {
  id?: string;
  entity_id: string;
  enabled: boolean;
  channel_email: boolean;
  channel_whatsapp: boolean;
  offset_pre: number;
  offset_late1: number;
  offset_late2: number;
  offset_late3: number;
  offset_critical: number;
  enable_critical: boolean;
  custom_messages: Record<string, string>;
};

export type ReminderLog = {
  id: string;
  entity_id: string;
  tenant_id: string;
  lease_id: string | null;
  receipt_id: string | null;
  period_start: string;
  level: ReminderLevel;
  channel: ReminderChannel;
  status: ReminderStatus;
  recipient: string | null;
  recipient_masked?: string | null;
  template_key?: string | null;
  subject: string | null;
  subject_hash?: string | null;
  message: string | null;
  message_hash?: string | null;
  error: string | null;
  error_code?: string | null;
  triggered_by: "auto" | "manual";
  remaining_amount: number | null;
  currency: string | null;
  created_at: string;
};

export const DEFAULT_SETTINGS: Omit<ReminderSettings, "entity_id"> = {
  enabled: true,
  channel_email: true,
  channel_whatsapp: false,
  offset_pre: -3,
  offset_late1: 1,
  offset_late2: 5,
  offset_late3: 10,
  offset_critical: 15,
  enable_critical: true,
  custom_messages: {},
};

type ReminderSettingsRow = Tables<"reminder_settings">;
type ReminderLogRow = Tables<"reminder_logs">;

function asRows<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : [];
}

export async function loadSettings(entityId: string): Promise<ReminderSettings> {
  const { data } = await supabase
    .from("reminder_settings")
    .select("*")
    .eq("entity_id", entityId)
    .maybeSingle();
  if (data) return data as unknown as ReminderSettingsRow as unknown as ReminderSettings;
  return { entity_id: entityId, ...DEFAULT_SETTINGS };
}

export async function saveSettings(s: ReminderSettings) {
  const payload = { ...s };
  const { data, error } = await supabase
    .from("reminder_settings")
    .upsert(payload, { onConflict: "entity_id" })
    .select()
    .maybeSingle();
  if (error) throw error;
  return data as unknown as ReminderSettingsRow as unknown as ReminderSettings;
}

export async function loadLogs(entityId: string, opts?: { tenantId?: string; limit?: number }) {
  let q = supabase
    .from("reminder_logs")
    .select("*")
    .eq("entity_id", entityId)
    .order("created_at", { ascending: false })
    .limit(opts?.limit ?? 200);
  if (opts?.tenantId) q = q.eq("tenant_id", opts.tenantId);
  const { data, error } = await q;
  if (error) throw error;
  return asRows<ReminderLogRow>(data) as unknown as ReminderLog[];
}

/** Triggers the edge function in manual mode. */
export async function sendManualReminder(opts: {
  tenantId: string;
  level: ReminderLevel;
  channel: ReminderChannel;
}) {
  const { data, error } = await supabase.functions.invoke("send-rent-reminders", {
    body: { manual: true, ...opts },
  });
  if (error) throw error;
  return data as { ok: boolean; status?: ReminderStatus; error?: string };
}

/** Runs the cron flow on demand (used by "Run now" button). */
export async function runAutoNow() {
  const { data, error } = await supabase.functions.invoke("send-rent-reminders", {
    body: {},
  });
  if (error) throw error;
  return data as {
    ok: boolean;
    sent: number;
    skipped: number;
    failed: number;
    processedEntities: number;
    resendConfigured: boolean;
  };
}

export function levelLabel(l: ReminderLevel): string {
  switch (l) {
    case 1: return "Rappel amical";
    case 2: return "Retard léger";
    case 3: return "Retard confirmé";
    case 4: return "Relance ferme";
    case 5: return "Critique";
  }
}

export function levelToneClass(l: ReminderLevel): string {
  switch (l) {
    case 1: return "bg-primary-soft text-primary";
    case 2: return "bg-amber-100 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400";
    case 3: return "bg-orange-100 text-orange-700 dark:bg-orange-950/30 dark:text-orange-400";
    case 4: return "bg-red-100 text-red-700 dark:bg-red-950/30 dark:text-red-400";
    case 5: return "bg-red-200 text-red-800 dark:bg-red-950/50 dark:text-red-300";
  }
}

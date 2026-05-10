// Edge Function: send-rent-reminders
// Runs daily via pg_cron. For each entity that has reminders enabled, finds the
// active leases with unpaid rent on the current month and sends the appropriate
// reminder (level 1..5) based on the days-since-due-date.
//
// Anti-spam: dedupes against reminder_logs (one entry per tenant/period/level/channel
// AND no more than one auto-reminder per tenant per day, all levels combined).
//
// Supports two modes:
//   - GET/POST without body  → cron mode, scans all entities
//   - POST { tenantId, level, channel, manual:true } → manual override

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// ---- P0 anti-abuse caps (Sprint 7.2.1) ----
const MAX_ENTITIES_PER_RUN = 100;
const MAX_LEASES_PER_RUN = 500;
const MAX_SENDS_PER_RUN = 300;
const MAX_LOGS_PER_RUN = 500;
const DAILY_LIMIT_PER_ENTITY = 100; // send-rent-reminders per entity/day

// ---- PII minimization helpers (Sprint 7.2.2) ----
function maskRecipient(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  if (v.includes("@")) {
    const [userRaw, domainRaw] = v.split("@");
    const user = (userRaw ?? "").trim();
    const domain = (domainRaw ?? "").trim();
    const domParts = domain.split(".");
    const domName = domParts[0] ?? "";
    const domTld = domParts.slice(1).join(".") || "";
    const userMasked =
      user.length <= 2 ? `${user[0] ?? "*"}***` : `${user.slice(0, 2)}***`;
    const domMasked =
      domName.length <= 2 ? `${domName[0] ?? "*"}***` : `${domName.slice(0, 2)}***`;
    return `${userMasked}@${domMasked}${domTld ? "." + domTld : ""}`;
  }
  const digits = v.replace(/\D/g, "");
  if (digits.length >= 7) {
    const keep = digits.length >= 12 ? 4 : 2;
    return `${"*".repeat(Math.max(0, digits.length - keep))}${digits.slice(-keep)}`;
  }
  return "[masked]";
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hashValue(value: string | null | undefined): Promise<string | null> {
  const v = (value ?? "").trim();
  if (!v) return null;
  return await sha256Hex(v);
}

function toErrorCode(err: unknown): string {
  const msg =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const m = String(msg || "").toLowerCase();
  if (m.includes("quota")) return "QUOTA_EXCEEDED";
  if (m.includes("insert") || m.includes("update")) return "DB_INSERT_FAILED";
  if (m.includes("email") || m.includes("resend")) return "EMAIL_SEND_FAILED";
  if (m.includes("sms") || m.includes("whatsapp")) return "SMS_SEND_FAILED";
  return "UNKNOWN_ERROR";
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const RESEND_GATEWAY = "https://connector-gateway.lovable.dev/resend";

type Level = 1 | 2 | 3 | 4 | 5;
type Channel = "email" | "whatsapp" | "in_app";

type TenantRow = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  entity_id: string;
  property_id: string | null;
  properties?: { name?: string | null } | null;
};

type LeaseRow = {
  id: string;
  tenant_id: string;
  property_id: string | null;
  rent: number | string | null;
  charges: number | string | null;
  due_day: number | string | null;
  tenants?: { id: string; full_name: string; email: string | null; phone: string | null } | null;
  properties?: { name?: string | null; currency?: string | null } | null;
};

type ReceiptRow = { id: string; amount: number | string; currency: string | null };
type ReminderSettingsRow = {
  entity_id: string;
  enabled: boolean;
  channel_email?: boolean;
  offset_pre: number;
  offset_late1: number;
  offset_late2: number;
  offset_late3: number;
  offset_critical: number;
  enable_critical: boolean;
};
type ReminderLogRow = { level: number; created_at: string | null };

function toNumber(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

const LEVEL_TONE: Record<Level, string> = {
  1: "Rappel amical",
  2: "Retard léger",
  3: "Retard confirmé",
  4: "Relance ferme",
  5: "Situation critique",
};

const LEVEL_COLOR: Record<Level, string> = {
  1: "#0f766e",
  2: "#d97706",
  3: "#dc2626",
  4: "#b91c1c",
  5: "#7f1d1d",
};

function fmtMoney(n: number, currency: string) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "XAF" ? 0 : 2,
  }).format(n);
}

function defaultBody(args: {
  level: Level;
  tenantName: string;
  amount: number;
  paid: number;
  remaining: number;
  currency: string;
  periodLabel: string;
  propertyName: string;
}): { subject: string; text: string } {
  const { level, tenantName, remaining, currency, periodLabel } = args;
  const amt = fmtMoney(remaining, currency);
  let body = "";
  switch (level) {
    case 1:
      body = `Bonjour ${tenantName},\n\nVotre loyer de ${periodLabel} arrive à échéance.\nMontant : ${amt}\n\nMerci de votre attention.`;
      break;
    case 2:
      body = `Bonjour ${tenantName},\n\nSauf erreur de notre part, votre loyer de ${periodLabel} n'a pas encore été réglé.\nMontant restant : ${amt}\n\nMerci de régulariser rapidement.`;
      break;
    case 3:
      body = `Bonjour ${tenantName},\n\nVotre loyer de ${periodLabel} présente un retard de paiement.\nMontant dû : ${amt}\n\nNous vous invitons à régulariser dès que possible.`;
      break;
    case 4:
      body = `Bonjour ${tenantName},\n\nMalgré nos précédents messages, votre loyer de ${periodLabel} reste impayé.\nMontant dû : ${amt}\n\nMerci de procéder à la régularisation sans délai.`;
      break;
    case 5:
      body = `Bonjour ${tenantName},\n\nVotre situation pour le loyer de ${periodLabel} nécessite une régularisation urgente (${amt}).\n\nMerci de nous contacter rapidement afin de trouver une solution.`;
      break;
  }
  return {
    subject: `${LEVEL_TONE[level]} — Loyer ${periodLabel}`,
    text: body,
  };
}

function buildHtml(args: {
  level: Level;
  text: string;
  entityName: string;
  remaining: number;
  amount: number;
  paid: number;
  currency: string;
  periodLabel: string;
  propertyName: string;
}) {
  const safe = args.text.replace(/\n/g, "<br/>");
  return `<!doctype html>
<html><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#f7f7f8;padding:24px;color:#111827">
  <div style="max-width:560px;margin:auto;background:white;border-radius:16px;padding:28px;box-shadow:0 2px 8px rgba(0,0,0,.04)">
    <div style="font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:${LEVEL_COLOR[args.level]};font-weight:700">${LEVEL_TONE[args.level]}</div>
    <h1 style="margin:8px 0 16px;font-size:20px">Loyer — ${args.periodLabel}</h1>
    <p style="color:#374151;margin:0 0 16px;line-height:1.5">${safe}</p>
    <div style="background:#f9fafb;border-radius:12px;padding:14px;margin:16px 0">
      <div style="font-size:12px;color:#6b7280">Bien</div>
      <div style="font-size:14px;font-weight:600">${args.propertyName || "—"}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <tr><td style="padding:6px 0;color:#6b7280">Montant dû</td><td style="text-align:right;font-weight:600">${fmtMoney(args.amount, args.currency)}</td></tr>
      <tr><td style="padding:6px 0;color:#6b7280">Payé</td><td style="text-align:right">${fmtMoney(args.paid, args.currency)}</td></tr>
      <tr><td style="padding:6px 0;color:#111;font-weight:700;border-top:1px solid #e5e7eb">Reste dû</td><td style="text-align:right;font-weight:700;border-top:1px solid #e5e7eb;color:${LEVEL_COLOR[args.level]}">${fmtMoney(args.remaining, args.currency)}</td></tr>
    </table>
    <p style="color:#9ca3af;font-size:12px;margin-top:24px">${args.entityName} · envoyé via Rentlya</p>
  </div>
</body></html>`;
}

async function sendResendEmail(opts: {
  lovableKey: string;
  resendKey: string;
  to: string;
  subject: string;
  html: string;
}) {
  const res = await fetch(`${RESEND_GATEWAY}/emails`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.lovableKey}`,
      "X-Connection-Api-Key": opts.resendKey,
    },
    body: JSON.stringify({
      from: "Rentlya <onboarding@resend.dev>",
      to: [opts.to],
      subject: opts.subject,
      html: opts.html,
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`resend ${res.status}: ${body}`);
  return body;
}

/** Determine which level should fire today, given the due day & today's date,
 *  and the configured offsets. Returns null if no level matches. */
function pickLevel(
  daysFromDue: number,
  cfg: {
    offset_pre: number;
    offset_late1: number;
    offset_late2: number;
    offset_late3: number;
    offset_critical: number;
    enable_critical: boolean;
  },
): Level | null {
  if (daysFromDue === cfg.offset_pre) return 1;
  if (daysFromDue === cfg.offset_late1) return 2;
  if (daysFromDue === cfg.offset_late2) return 3;
  if (daysFromDue === cfg.offset_late3) return 4;
  if (cfg.enable_critical && daysFromDue === cfg.offset_critical) return 5;
  return null;
}

function periodLabelFr(periodStart: string) {
  const d = new Date(periodStart + "T00:00:00Z");
  return d.toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  let lockAcquired = false;
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const CRON_SECRET = Deno.env.get("CRON_SECRET");
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);
    const resendReady = Boolean(LOVABLE_API_KEY && RESEND_API_KEY);

    // ===== AUTH GUARD =====
    // Accept either:
    //  - X-Cron-Secret header matching CRON_SECRET (cron mode)
    //  - Authorization Bearer JWT of an authenticated user (manual mode)
    const cronHeader = req.headers.get("x-cron-secret");
    const isCron = !!CRON_SECRET && cronHeader === CRON_SECRET;
    let authUserId: string | null = null;
    if (!isCron) {
      const authHeader = req.headers.get("Authorization") ?? "";
      if (!authHeader.startsWith("Bearer ")) {
        return new Response(
          JSON.stringify({ ok: false, error: "unauthorized" }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      });
      const token = authHeader.replace("Bearer ", "");
      const { data: claimsData, error: claimsErr } = await userClient.auth.getClaims(token);
      if (claimsErr || !claimsData?.claims?.sub) {
        return new Response(
          JSON.stringify({ ok: false, error: "unauthorized" }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      authUserId = claimsData.claims.sub as string;
    }

    // ===== ANTI-CONCURRENCY (cron/auto only) =====
    if (isCron) {
      const { data: ok } = await supabase.rpc("try_edge_function_lock", {
        _lock_key: "send-rent-reminders",
      });
      lockAcquired = !!ok;
      if (!lockAcquired) {
        return new Response(
          JSON.stringify({ ok: true, skipped: true, reason: "already_running" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }

    // Manual mode payload?
    let manual: {
      tenantId?: string;
      level?: Level;
      channel?: Channel;
      manual?: boolean;
      entityId?: string;
    } | null = null;
    if (req.method === "POST") {
      try {
        const txt = await req.text();
        if (txt) manual = JSON.parse(txt);
      } catch {
        manual = null;
      }
    }

    const today = new Date();
    const periodStart = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1),
    )
      .toISOString()
      .slice(0, 10);
    const periodLabel = periodLabelFr(periodStart);
    const todayDay = today.getUTCDate();

    // ----- MANUAL MODE -----
    if (manual?.manual && manual.tenantId && manual.level) {
      const lvl = manual.level as Level;
      const channel: Channel = manual.channel ?? "email";

      const { data: tenant } = await supabase
        .from("tenants")
        .select("id, full_name, email, phone, entity_id, property_id, properties(name)")
        .eq("id", manual.tenantId)
        .maybeSingle();
      const tenantRow = tenant as unknown as TenantRow | null;
      if (!tenantRow) {
        return new Response(
          JSON.stringify({ ok: false, error: "tenant_not_found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      // ===== ENTITY AUTHORIZATION =====
      // Manual sends require the caller to be owner/manager/accountant of the tenant's entity.
      if (!isCron) {
        if (!authUserId) {
          return new Response(
            JSON.stringify({ ok: false, error: "unauthorized" }),
            { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
        const { data: roleOk } = await supabase.rpc("has_entity_role", {
          _entity: tenantRow.entity_id,
          _user: authUserId,
          _roles: ["owner", "manager", "accountant"],
        });
        if (!roleOk) {
          return new Response(
            JSON.stringify({ ok: false, error: "forbidden" }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }

      const { data: lease } = await supabase
        .from("leases")
        .select("id, rent, charges, currency:property_id, property_id, properties(name, currency)")
        .eq("tenant_id", manual.tenantId)
        .eq("status", "active")
        .order("start_date", { ascending: false })
        .limit(1)
        .maybeSingle();
      const leaseRow = lease as unknown as LeaseRow | null;

      const { data: receipt } = await supabase
        .from("receipts")
        .select("id, amount, currency")
        .eq("tenant_id", manual.tenantId)
        .eq("period_start", periodStart)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const receiptRow = receipt as unknown as ReceiptRow | null;

      const amount = toNumber(
        receiptRow?.amount ??
          (leaseRow ? toNumber(leaseRow.rent, 0) + toNumber(leaseRow.charges, 0) : 0),
        0,
      );
      let paid = 0;
      if (receiptRow?.id) {
        const { data: paidRow } = await supabase.rpc("receipt_paid_rent_amount", {
          _receipt: receiptRow.id,
        });
        paid = toNumber(paidRow, 0);
      }
      const remaining = Math.max(0, amount - paid);
      const currency = (receiptRow?.currency ?? leaseRow?.properties?.currency ?? "EUR") as string;
      const propertyName = tenantRow.properties?.name ?? "";

      const tpl = defaultBody({
        level: lvl,
        tenantName: tenant.full_name,
        amount,
        paid,
        remaining,
        currency,
        periodLabel,
        propertyName,
      });

      let status: "sent" | "failed" | "skipped" = "sent";
      let error: string | null = null;
      let recipient = "";
      const template_key = `rent_reminder_level_${lvl}`;

      if (channel === "email") {
        recipient = tenant.email ?? "";
        if (!recipient) {
          status = "failed";
          error = "no_email";
        } else if (!resendReady) {
          status = "failed";
          error = "resend_not_configured";
        } else {
          try {
            await sendResendEmail({
              lovableKey: LOVABLE_API_KEY!,
              resendKey: RESEND_API_KEY!,
              to: recipient,
              subject: tpl.subject,
              html: buildHtml({
                level: lvl,
                text: tpl.text,
                entityName: "",
                remaining,
                amount,
                paid,
                currency,
                periodLabel,
                propertyName,
              }),
            });
          } catch (e) {
            status = "failed";
            error = e instanceof Error ? e.message : "send_failed";
          }
        }
      } else if (channel === "whatsapp") {
        // Manual WA = we just log; actual link is built client-side
        recipient = tenant.phone ?? "";
        status = recipient ? "sent" : "failed";
        if (!recipient) error = "no_phone";
      } else {
        recipient = "";
      }

      await supabase.from("reminder_logs").insert({
        entity_id: tenantRow.entity_id,
        tenant_id: tenantRow.id,
        lease_id: leaseRow?.id ?? null,
        receipt_id: receiptRow?.id ?? null,
        period_start: periodStart,
        level: lvl,
        channel,
        status,
        recipient,
        recipient_masked: maskRecipient(recipient),
        recipient_hash: await hashValue(recipient),
        subject: tpl.subject,
        subject_hash: await hashValue(tpl.subject),
        message: tpl.text,
        message_hash: await hashValue(tpl.text),
        error,
        error_code: error ? toErrorCode(error) : null,
        template_key,
        triggered_by: "manual",
        remaining_amount: remaining,
        currency,
      });

      return new Response(
        JSON.stringify({ ok: status !== "failed", status, error }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // ----- AUTO / CRON MODE -----
    // Reserved to cron callers only — authenticated users must use manual mode.
    if (!isCron) {
      return new Response(
        JSON.stringify({ ok: false, error: "forbidden_auto_mode_requires_cron_secret" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    // Load enabled settings
    const { data: settingsList } = await supabase
      .from("reminder_settings")
      .select("*")
      .eq("enabled", true);

    let processedEntities = 0;
    let processedLeases = 0;
    let sent = 0;
    let skipped = 0;
    let failed = 0;
    let skippedQuota = 0;
    let logsWritten = 0;
    let limited = false;
    const debug: { tenant: string; level: Level; remaining: number; daysFromDue: number }[] = [];

    for (const cfg of (settingsList ?? []) as unknown as ReminderSettingsRow[]) {
      if (processedEntities >= MAX_ENTITIES_PER_RUN) {
        limited = true;
        break;
      }
      if (sent >= MAX_SENDS_PER_RUN) {
        limited = true;
        break;
      }
      if (logsWritten >= MAX_LOGS_PER_RUN) {
        limited = true;
        break;
      }
      processedEntities++;

      // Active leases for this entity
      const { data: leases } = await supabase
        .from("leases")
        .select(
          "id, tenant_id, property_id, rent, charges, due_day, currency:property_id, tenants(id, full_name, email, phone), properties(name, currency)",
        )
        .eq("entity_id", cfg.entity_id)
        .eq("status", "active");

      for (const lease of (leases ?? []) as unknown as LeaseRow[]) {
        if (processedLeases >= MAX_LEASES_PER_RUN) {
          limited = true;
          break;
        }
        if (sent >= MAX_SENDS_PER_RUN) {
          limited = true;
          break;
        }
        if (logsWritten >= MAX_LOGS_PER_RUN) {
          limited = true;
          break;
        }
        processedLeases++;
        const dueDay = toNumber(lease.due_day ?? 5, 5);
        const daysFromDue = todayDay - dueDay;
        const level = pickLevel(daysFromDue, cfg);
        if (!level) continue;

        // Find or compute current month receipt
        const { data: receipt } = await supabase
          .from("receipts")
          .select("id, amount, currency")
          .eq("tenant_id", lease.tenant_id)
          .eq("period_start", periodStart)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const receiptRow = receipt as unknown as ReceiptRow | null;

        const amount = toNumber(
          receiptRow?.amount ?? (toNumber(lease.rent, 0) + toNumber(lease.charges, 0)),
          0,
        );
        let paid = 0;
        if (receiptRow?.id) {
          const { data: paidRow } = await supabase.rpc("receipt_paid_rent_amount", {
            _receipt: receiptRow.id,
          });
          paid = toNumber(paidRow, 0);
        }
        const remaining = Math.max(0, amount - paid);

        // Stop conditions
        if (remaining <= 0) {
          skipped++;
          continue;
        }
        if (level === 1 && daysFromDue >= 0) {
          // Pre-due reminder only makes sense before due day
          continue;
        }

        const tenant = lease.tenants;
        if (!tenant) {
          skipped++;
          continue;
        }

        const currency = (receiptRow?.currency ??
          lease.properties?.currency ??
          "EUR") as string;
        const propertyName = lease.properties?.name ?? "";

        // Anti-spam: same level/channel already sent for this period?
        const { data: existing } = await supabase
          .from("reminder_logs")
          .select("id, channel, level, created_at")
          .eq("tenant_id", tenant.id)
          .eq("period_start", periodStart);

        const alreadySameLevel = ((existing ?? []) as unknown as ReminderLogRow[]).some(
          (e) => e.level === level,
        );
        if (alreadySameLevel) {
          skipped++;
          continue;
        }
        // No more than 1 auto reminder per tenant per day
        const todayStr = new Date().toISOString().slice(0, 10);
        const todaySent = ((existing ?? []) as unknown as ReminderLogRow[]).some((e) =>
          (e.created_at ?? "").startsWith(todayStr),
        );
        if (todaySent) {
          skipped++;
          continue;
        }

        const tpl = defaultBody({
          level,
          tenantName: tenant.full_name,
          amount,
          paid,
          remaining,
          currency,
          periodLabel,
          propertyName,
        });

        // Email channel
        if (cfg.channel_email && tenant.email) {
          if (logsWritten >= MAX_LOGS_PER_RUN || sent >= MAX_SENDS_PER_RUN) {
            limited = true;
            break;
          }
          const { data: allowed } = await supabase.rpc("increment_edge_function_usage", {
            _entity_id: cfg.entity_id,
            _function_name: "send-rent-reminders",
            _increment: 1,
            _daily_limit: DAILY_LIMIT_PER_ENTITY,
          });
          if (!allowed) {
            skippedQuota++;
            skipped++;
            continue;
          }
          let status: "sent" | "failed" = "sent";
          let error: string | null = null;
          if (!resendReady) {
            status = "failed";
            error = "resend_not_configured";
          } else {
            try {
              await sendResendEmail({
                lovableKey: LOVABLE_API_KEY!,
                resendKey: RESEND_API_KEY!,
                to: tenant.email,
                subject: tpl.subject,
                html: buildHtml({
                  level,
                  text: tpl.text,
                  entityName: "",
                  remaining,
                  amount,
                  paid,
                  currency,
                  periodLabel,
                  propertyName,
                }),
              });
            } catch (e) {
              status = "failed";
              error = e instanceof Error ? e.message : "send_failed";
            }
          }
          const template_key = `rent_reminder_level_${level}`;
          await supabase.from("reminder_logs").insert({
            entity_id: cfg.entity_id,
            tenant_id: tenant.id,
            lease_id: lease.id,
            receipt_id: receiptRow?.id ?? null,
            period_start: periodStart,
            level,
            channel: "email",
            status,
            recipient: tenant.email,
            recipient_masked: maskRecipient(tenant.email),
            recipient_hash: await hashValue(tenant.email),
            subject: tpl.subject,
            subject_hash: await hashValue(tpl.subject),
            message: tpl.text,
            message_hash: await hashValue(tpl.text),
            error,
            error_code: error ? toErrorCode(error) : null,
            template_key,
            triggered_by: "auto",
            remaining_amount: remaining,
            currency,
          });
          if (status === "sent") sent++;
          else failed++;
          logsWritten++;
        } else {
          if (logsWritten >= MAX_LOGS_PER_RUN || sent >= MAX_SENDS_PER_RUN) {
            limited = true;
            break;
          }
          const { data: allowed } = await supabase.rpc("increment_edge_function_usage", {
            _entity_id: cfg.entity_id,
            _function_name: "send-rent-reminders",
            _increment: 1,
            _daily_limit: DAILY_LIMIT_PER_ENTITY,
          });
          if (!allowed) {
            skippedQuota++;
            skipped++;
            continue;
          }
          const recipient = tenant.email ?? tenant.phone ?? "";
          const template_key = `rent_reminder_level_${level}`;
          // Always log an in_app entry so user sees there's something to do
          await supabase.from("reminder_logs").insert({
            entity_id: cfg.entity_id,
            tenant_id: tenant.id,
            lease_id: lease.id,
            receipt_id: receiptRow?.id ?? null,
            period_start: periodStart,
            level,
            channel: "in_app",
            status: "sent",
            recipient,
            recipient_masked: maskRecipient(recipient),
            recipient_hash: await hashValue(recipient),
            subject: tpl.subject,
            subject_hash: await hashValue(tpl.subject),
            message: tpl.text,
            message_hash: await hashValue(tpl.text),
            error: null,
            error_code: null,
            template_key,
            triggered_by: "auto",
            remaining_amount: remaining,
            currency,
          });
          sent++;
          logsWritten++;
        }

        debug.push({
          tenant: tenant.full_name,
          level,
          remaining,
          daysFromDue,
        });
      }
      if (limited) break;
    }

    return new Response(
      JSON.stringify({
        ok: true,
        mode: "auto",
        processedEntities,
        processedLeases,
        sent,
        skipped,
        failed,
        skippedQuota,
        limited,
        resendConfigured: resendReady,
        debug,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown";
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } finally {
    try {
      const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
      const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      if (lockAcquired && SUPABASE_URL && SERVICE_ROLE) {
        const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);
        await supabase.rpc("release_edge_function_lock", { _lock_key: "send-rent-reminders" });
      }
    } catch {
      // best effort
    }
  }
});

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { useEntity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import {
  loadSettings,
  saveSettings,
  loadLogs,
  runAutoNow,
  levelLabel,
  levelToneClass,
  type ReminderSettings,
  type ReminderLog,
} from "@/lib/reminders";
import { toast } from "sonner";
import { Mail, MessageCircle, Bell, Play, CheckCircle2, AlertTriangle, ChevronRight } from "lucide-react";

function getErrorMessage(e: unknown): string | null {
  if (!e || typeof e !== "object") return null;
  if (!("message" in e)) return null;
  const msg = (e as { message?: unknown }).message;
  return typeof msg === "string" ? msg : null;
}

export default function Reminders() {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const [settings, setSettings] = useState<ReminderSettings | null>(null);
  const [logs, setLogs] = useState<ReminderLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);

  async function load() {
    if (!currentEntity) return;
    setLoading(true);
    try {
      const [s, l] = await Promise.all([
        loadSettings(currentEntity.id),
        loadLogs(currentEntity.id, { limit: 100 }),
      ]);
      setSettings(s);
      setLogs(l);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentEntity?.id]);

  async function handleSave() {
    if (!settings) return;
    setSaving(true);
    try {
      const out = await saveSettings(settings);
      setSettings(out);
      toast.success(t("reminders.savedToast"));
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) ?? "Erreur");
    } finally {
      setSaving(false);
    }
  }

  async function handleRunNow() {
    setRunning(true);
    try {
      const r = await runAutoNow();
      if (r.ok) {
        toast.success(`${r.sent} ${t("reminders.sent")} · ${r.skipped} ${t("reminders.skipped")} · ${r.failed} ${t("reminders.failed")}`);
        load();
      } else {
        toast.error("Erreur");
      }
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) ?? "Erreur");
    } finally {
      setRunning(false);
    }
  }

  if (loading || !settings) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("reminders.title")} subtitle={t("reminders.subtitle")} />
        <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
      </div>
    );
  }

  const sentCount = logs.filter(l => l.status === "sent").length;
  const failedCount = logs.filter(l => l.status === "failed").length;

  return (
    <div className="space-y-5 pb-8">
      <PageHeader
        title={t("reminders.title")}
        subtitle={t("reminders.subtitle")}
        right={
          <Button onClick={handleRunNow} disabled={running} size="sm" variant="outline" className="rounded-xl">
            <Play className="mr-1.5 h-3.5 w-3.5" />
            {running ? t("reminders.running") : t("reminders.runNow")}
          </Button>
        }
      />

      {/* Status cards */}
      <div className="grid grid-cols-3 gap-3">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-muted-foreground">{t("reminders.status")}</span>
            <Bell className={`h-4 w-4 ${settings.enabled ? "text-primary" : "text-muted-foreground"}`} />
          </div>
          <div className="mt-1 text-lg font-bold">
            {settings.enabled ? t("reminders.active") : t("reminders.inactive")}
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-muted-foreground">{t("reminders.sentCount")}</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-1 text-lg font-bold">{sentCount}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-muted-foreground">{t("reminders.failedCount")}</span>
            <AlertTriangle className="h-4 w-4 text-red-500" />
          </div>
          <div className="mt-1 text-lg font-bold">{failedCount}</div>
        </Card>
      </div>

      {/* Settings */}
      <Card className="p-4 space-y-4">
        <h2 className="font-semibold">{t("reminders.config")}</h2>

        <div className="flex items-center justify-between">
          <div>
            <Label className="text-sm font-medium">{t("reminders.enabled")}</Label>
            <p className="text-xs text-muted-foreground">{t("reminders.enabledHint")}</p>
          </div>
          <Switch
            checked={settings.enabled}
            onCheckedChange={(v) => setSettings({ ...settings, enabled: v })}
          />
        </div>

        <div className="border-t pt-4 space-y-3">
          <Label className="text-sm font-medium">{t("reminders.channels")}</Label>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm">{t("reminders.email")}</span>
            </div>
            <Switch
              checked={settings.channel_email}
              onCheckedChange={(v) => setSettings({ ...settings, channel_email: v })}
            />
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm">{t("reminders.whatsapp")}</span>
            </div>
            <Switch
              checked={settings.channel_whatsapp}
              onCheckedChange={(v) => setSettings({ ...settings, channel_whatsapp: v })}
            />
          </div>
          <p className="text-[11px] text-muted-foreground">{t("reminders.whatsappHint")}</p>
        </div>

        <div className="border-t pt-4 space-y-3">
          <Label className="text-sm font-medium">{t("reminders.timing")}</Label>
          <p className="text-xs text-muted-foreground">{t("reminders.timingHint")}</p>
          <div className="grid grid-cols-2 gap-3">
            <OffsetField
              label={t("reminders.lvl1")}
              value={settings.offset_pre}
              onChange={(v) => setSettings({ ...settings, offset_pre: v })}
            />
            <OffsetField
              label={t("reminders.lvl2")}
              value={settings.offset_late1}
              onChange={(v) => setSettings({ ...settings, offset_late1: v })}
            />
            <OffsetField
              label={t("reminders.lvl3")}
              value={settings.offset_late2}
              onChange={(v) => setSettings({ ...settings, offset_late2: v })}
            />
            <OffsetField
              label={t("reminders.lvl4")}
              value={settings.offset_late3}
              onChange={(v) => setSettings({ ...settings, offset_late3: v })}
            />
          </div>
          <div className="flex items-center justify-between border-t pt-3">
            <div>
              <Label className="text-sm">{t("reminders.lvl5")}</Label>
              <p className="text-[11px] text-muted-foreground">{t("reminders.lvl5Hint")}</p>
            </div>
            <Switch
              checked={settings.enable_critical}
              onCheckedChange={(v) => setSettings({ ...settings, enable_critical: v })}
            />
          </div>
          {settings.enable_critical && (
            <OffsetField
              label={t("reminders.lvl5Offset")}
              value={settings.offset_critical}
              onChange={(v) => setSettings({ ...settings, offset_critical: v })}
            />
          )}
        </div>

        <Button onClick={handleSave} disabled={saving} className="w-full rounded-xl">
          {saving ? t("common.loading") : t("common.save")}
        </Button>
      </Card>

      {/* History */}
      <Card className="p-4">
        <h2 className="mb-3 font-semibold">{t("reminders.history")}</h2>
        {logs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("reminders.noHistory")}</p>
        ) : (
          <ul className="divide-y divide-border/60">
            {logs.map((l) => (
              <li key={l.id} className="py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${levelToneClass(l.level)}`}>
                        {levelLabel(l.level)}
                      </span>
                      <ChannelIcon channel={l.channel} />
                      {l.status === "failed" && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700 dark:bg-red-950/30 dark:text-red-400">
                          {t("reminders.failed")}
                        </span>
                      )}
                      <span className="text-[10px] uppercase text-muted-foreground">
                        {l.triggered_by === "manual" ? t("reminders.manual") : t("reminders.auto")}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-sm">{l.subject ?? l.template_key ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">{l.recipient_masked ?? l.recipient ?? "—"}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(l.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })}
                    </p>
                    <Link to={`/tenants/${l.tenant_id}`} className="text-primary inline-flex items-center text-xs hover:underline">
                      {t("common.view")} <ChevronRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function OffsetField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1"
      />
    </div>
  );
}

function ChannelIcon({ channel }: { channel: string }) {
  if (channel === "email") return <Mail className="h-3.5 w-3.5 text-muted-foreground" />;
  if (channel === "whatsapp") return <MessageCircle className="h-3.5 w-3.5 text-muted-foreground" />;
  return <Bell className="h-3.5 w-3.5 text-muted-foreground" />;
}

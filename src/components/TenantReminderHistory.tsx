import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  loadLogs,
  sendManualReminder,
  levelLabel,
  levelToneClass,
  type ReminderChannel,
  type ReminderLog,
  type ReminderLevel,
  type ReminderStatus,
} from "@/lib/reminders";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Bell, Mail, MessageCircle, Send, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@/contexts/I18nContext";

type ReminderLogRow = ReminderLog;
type ReminderLogChannel = ReminderChannel;
type ReminderLogStatus = ReminderStatus;

function getErrorMessage(e: unknown): string | null {
  if (e && typeof e === "object" && "message" in e) {
    const msg = (e as { message?: unknown }).message;
    return typeof msg === "string" ? msg : null;
  }
  return null;
}

export default function TenantReminderHistory({ entityId, tenantId }: { entityId: string; tenantId: string }) {
  const { t } = useTranslation();
  const [logs, setLogs] = useState<ReminderLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  async function reload() {
    setLoading(true);
    try {
      const l = await loadLogs(entityId, { tenantId, limit: 30 });
      setLogs(l);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId, tenantId]);

  async function handleSend(level: ReminderLevel, channel: "email" | "whatsapp") {
    setSending(true);
    try {
      const r = await sendManualReminder({ tenantId, level, channel });
      if (r.ok) {
        toast.success(t("reminders.manualSent"));
        reload();
      } else {
        toast.error(`${t("reminders.manualFailed")}: ${r.error ?? ""}`);
      }
    } catch (e: unknown) {
      toast.error(getErrorMessage(e) ?? "Error");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="card-surface space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{t("reminders.tenantHistory")}</h3>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={sending} className="rounded-xl text-xs">
              <Send className="mr-1 h-3.5 w-3.5" />
              {t("reminders.sendManual")}
              <ChevronDown className="ml-1 h-3 w-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="text-xs">{t("reminders.chooseLevel")}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {([1, 2, 3, 4, 5] as ReminderLevel[]).map((lvl) => (
              <div key={lvl}>
                <DropdownMenuItem onClick={() => handleSend(lvl, "email")}>
                  <Mail className="mr-2 h-3.5 w-3.5" /> {levelLabel(lvl)}
                </DropdownMenuItem>
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {loading ? (
        <p className="text-xs text-muted-foreground">{t("common.loading")}</p>
      ) : logs.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("reminders.noHistory")}</p>
      ) : (
        <ul className="divide-y divide-border/50">
          {logs.slice(0, 8).map((l) => (
            <li key={l.id} className="flex items-center gap-2 py-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${levelToneClass(l.level)}`}>
                {levelLabel(l.level)}
              </span>
              {l.channel === "email" ? <Mail className="h-3 w-3 text-muted-foreground" /> : l.channel === "whatsapp" ? <MessageCircle className="h-3 w-3 text-muted-foreground" /> : <Bell className="h-3 w-3 text-muted-foreground" />}
              <span className="flex-1 truncate text-muted-foreground">{(l as any).recipient_masked ?? l.recipient ?? "—"}</span>
              {l.status === "failed" && <span className="text-[10px] font-semibold text-red-600">!</span>}
              <span className="text-[10px] text-muted-foreground">
                {new Date(l.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })}
              </span>
            </li>
          ))}
          {logs.length > 8 && (
            <li className="pt-2 text-right">
              <Link to="/reminders" className="text-xs text-primary hover:underline">+{logs.length - 8}</Link>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

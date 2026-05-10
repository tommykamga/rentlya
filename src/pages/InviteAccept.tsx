import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useEntity } from "@/contexts/EntityContext";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useTranslation } from "@/contexts/I18nContext";
import { track } from "@/lib/analytics/track";
import { ANALYTICS_INVITE_ROLES } from "@/lib/analytics/billing";

type AcceptResult =
  | { ok: true; entity_id: string; role: string }
  | { ok: false; error: string };

export default function InviteAccept() {
  const { t } = useTranslation();
  const { token } = useParams();
  const nav = useNavigate();
  const { user, loading } = useAuth();
  const { refresh, setCurrentEntityId } = useEntity();
  const [status, setStatus] = useState<"idle" | "working" | "done" | "error">("idle");
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const tokenStr = (token ?? "").trim();

  useEffect(() => {
    // t omitted from deps: invitation RPC must run once per token; language change should not re-trigger acceptance.
    let mounted = true;
    (async () => {
      if (!user) return;
      if (!tokenStr) return;
      setStatus("working");
      try {
        const { data, error } = await supabase.rpc("accept_invitation", { _token: tokenStr });
        if (error) throw error;
        const res = data as AcceptResult;
        if (!res || res.ok !== true) {
          const code = (res as { error?: string } | null)?.error ?? "UNKNOWN_ERROR";
          if (!mounted) return;
          setErrorCode(code);
          setStatus("error");
          return;
        }
        if ((ANALYTICS_INVITE_ROLES as readonly string[]).includes(res.role)) {
          void track("invite.accepted", { role: res.role });
        }
        setCurrentEntityId(res.entity_id);
        await refresh();
        if (!mounted) return;
        toast.success(t("inviteAccept.toastAccepted"));
        setStatus("done");
        nav("/", { replace: true });
      } catch (e: unknown) {
        const msg =
          e && typeof e === "object" && "message" in e ? String((e as { message?: unknown }).message ?? "") : "";
        const code =
          msg.includes("INVITATION_EXPIRED") ? "INVITATION_EXPIRED" : "invitation_not_found_or_invalid";
        if (!mounted) return;
        setErrorCode(code);
        setStatus("error");
      }
    })();
    return () => {
      mounted = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- t omitted: RPC must not re-run on language change
  }, [user, tokenStr, nav, refresh, setCurrentEntityId]);

  if (!loading && !user) {
    return <Navigate to={`/auth?next=${encodeURIComponent(`/invite/${tokenStr}`)}`} replace />;
  }

  const title =
    status === "working"
      ? t("inviteAccept.titleWorking")
      : status === "done"
        ? t("inviteAccept.titleDone")
        : status === "error"
          ? t("inviteAccept.titleError")
          : t("inviteAccept.titleIdle");

  const subtitle =
    status === "error" && errorCode === "INVITATION_EXPIRED"
      ? t("inviteAccept.subtitleExpired")
      : status === "error"
        ? t("inviteAccept.subtitleInvalid")
        : t("inviteAccept.subtitleDefault");

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-soft px-4">
      <div className="w-full max-w-sm card-surface p-6">
        <h1 className="text-base font-semibold">{title}</h1>
        <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>

        <div className="mt-5">
          {status === "working" || loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("inviteAccept.processing")}
            </div>
          ) : status === "error" ? (
            <Button className="w-full rounded-xl" variant="outline" onClick={() => nav("/", { replace: true })}>
              {t("inviteAccept.backHome")}
            </Button>
          ) : (
            <Button className="w-full rounded-xl" onClick={() => nav("/", { replace: true })}>
              {t("inviteAccept.continue")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

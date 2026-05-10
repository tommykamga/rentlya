import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Loader2, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useTranslation } from "@/contexts/I18nContext";
import rentlyaLogo from "@/assets/rentlya-logo.png";

/**
 * Public route. The user lands here after clicking the recovery link in the
 * password-reset email. Supabase exchanges the token automatically and emits a
 * `PASSWORD_RECOVERY` event — we must let the user set a new password BEFORE
 * any other redirect happens.
 */
export default function ResetPassword() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);

  // Detect that we are inside a recovery flow (link from email).
  useEffect(() => {
    const hash = window.location.hash || "";
    if (hash.includes("type=recovery")) setRecoveryReady(true);

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setRecoveryReady(true);
    });
    return () => { sub.subscription.unsubscribe(); };
  }, []);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      toast.error(t("auth.reset.errorTooShort"));
      return;
    }
    if (password !== confirm) {
      toast.error(t("auth.reset.errorMismatch"));
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) { toast.error(error.message); return; }

    toast.success(t("auth.reset.success"));
    // Sign out so the user explicitly logs in with the new password.
    await supabase.auth.signOut();
    navigate("/auth", { replace: true });
  };

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-soft px-4">
      <div className="w-full max-w-sm">
        <div className="mb-7 flex flex-col items-center">
          <img src={rentlyaLogo} alt="RENTLYA" className="mb-3 h-16 w-16 object-contain drop-shadow-[0_4px_20px_hsl(var(--primary)/0.25)]" />
          <h1 className="text-2xl font-bold tracking-tight" style={{ letterSpacing: "0.15em" }}>RENTLYA</h1>
        </div>

        <div className="card-surface p-6">
          <div className="mb-4 flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary-soft text-primary">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-semibold">{t("auth.reset.title")}</h2>
              <p className="text-xs text-muted-foreground">{t("auth.reset.subtitle")}</p>
            </div>
          </div>

          {!recoveryReady ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{t("auth.reset.invalidLink")}</p>
              <Button onClick={() => navigate("/auth", { replace: true })} className="w-full rounded-xl">
                {t("auth.reset.backToSignin")}
              </Button>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="new-password">{t("auth.reset.newPassword")}</Label>
                <div className="relative">
                  <Input
                    id="new-password"
                    type={show ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                    aria-label={show ? "Hide password" : "Show password"}
                  >
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm-password">{t("auth.reset.confirmPassword")}</Label>
                <Input
                  id="confirm-password"
                  type={show ? "text" : "password"}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  required
                  minLength={6}
                  autoComplete="new-password"
                />
              </div>
              <Button type="submit" disabled={loading} className="w-full rounded-xl">
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("auth.reset.submit")}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

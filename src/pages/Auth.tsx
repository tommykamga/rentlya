import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Loader2, Eye, EyeOff, ArrowLeft } from "lucide-react";
import { useTranslation } from "@/contexts/I18nContext";
import rentlyaLogo from "@/assets/rentlya-logo.png";

type Mode = "signin" | "signup" | "forgot";

function errorMessage(e: unknown): string | null {
  if (!e || typeof e !== "object") return null;
  if (!("message" in e)) return null;
  const msg = (e as { message?: unknown }).message;
  return typeof msg === "string" ? msg : null;
}

export default function Auth() {
  const navigate = useNavigate();
  const loc = useLocation();
  const { user } = useAuth();
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const next =
    (loc.search ? new URLSearchParams(loc.search).get("next") : null) ||
    ((loc.state as { from?: { pathname?: string; search?: string } } | null)?.from
      ? `${(loc.state as { from?: { pathname?: string; search?: string } }).from?.pathname ?? "/"}${(loc.state as { from?: { pathname?: string; search?: string } }).from?.search ?? ""}`
      : null) ||
    "/";

  useEffect(() => {
    if (user) navigate(next, { replace: true });
  }, [user, navigate, next]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email, password,
          options: {
            emailRedirectTo: `${window.location.origin}/`,
            data: { full_name: name },
          },
        });
        if (error) throw error;
        toast.success(t("auth.accountCreated"));
      } else if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        // Redirect to intended page (e.g. invite accept flow)
        navigate(next, { replace: true });
      } else {
        // Forgot password — never reveal whether the email exists.
        await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        toast.success(t("auth.forgot.neutralSent"));
        setMode("signin");
        setPassword("");
      }
    } catch (err: unknown) {
      toast.error(errorMessage(err) ?? t("common.somethingWrong"));
    } finally {
      setLoading(false);
    }
  };

  const isForgot = mode === "forgot";

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-soft px-4">
      <div className="w-full max-w-sm">
        <div className="mb-7 flex flex-col items-center">
          <img src={rentlyaLogo} alt="RENTLYA" className="mb-3 h-16 w-16 object-contain drop-shadow-[0_4px_20px_hsl(var(--primary)/0.25)]" />
          <h1 className="text-2xl font-bold tracking-tight" style={{ letterSpacing: "0.15em" }}>RENTLYA</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("auth.tagline")}</p>
        </div>

        <div className="card-surface p-6">
          {!isForgot ? (
            <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
              {(["signin", "signup"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded-lg py-2 text-sm font-medium transition ${
                    mode === m ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"
                  }`}
                >
                  {m === "signin" ? t("auth.signin") : t("auth.signup")}
                </button>
              ))}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setMode("signin")}
              className="mb-4 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> {t("auth.forgot.back")}
            </button>
          )}

          {isForgot && (
            <div className="mb-4 space-y-1">
              <h2 className="text-base font-semibold">{t("auth.forgot.title")}</h2>
              <p className="text-xs text-muted-foreground">{t("auth.forgot.subtitle")}</p>
            </div>
          )}

          <form onSubmit={onSubmit} className="space-y-4">
            {mode === "signup" && (
              <div className="space-y-1.5">
                <Label htmlFor="name">{t("auth.fullName")}</Label>
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("auth.email")}</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                maxLength={255}
              />
            </div>

            {!isForgot && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">{t("auth.password")}</Label>
                  {mode === "signin" && (
                    <button
                      type="button"
                      onClick={() => setMode("forgot")}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      {t("auth.forgot.link")}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground hover:text-foreground"
                    aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            <Button type="submit" disabled={loading} className="w-full rounded-xl">
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isForgot
                ? t("auth.forgot.submit")
                : mode === "signin"
                ? t("auth.signin")
                : t("auth.signup")}
            </Button>
          </form>
        </div>
        <p className="mt-6 text-center text-xs text-muted-foreground">{t("auth.terms")}</p>
      </div>
    </div>
  );
}

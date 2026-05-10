import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Sparkles,
  Check,
  TrendingUp,
  Banknote,
  BellRing,
  FileText,
  Clock,
  AlertCircle,
  type LucideIcon,
} from "lucide-react";
import {
  subscribeUpgrade,
  setPlan,
  startTrial,
  usePlan,
  TRIAL_DURATION_DAYS,
  type UpgradeReason,
  type UpgradeContext,
} from "@/lib/billing/usePlan";
import { toast } from "sonner";
import SocialProof from "@/components/billing/SocialProof";
import { useTranslation } from "@/contexts/I18nContext";
import { track } from "@/lib/analytics/track";

/**
 * UX RULE — UPGRADE SOFT SELL
 * Le modal d'upgrade doit valoriser le bénéfice utilisateur,
 * pas culpabiliser. Animation douce, ton premium, jamais agressif.
 */

type TrialUiError = "already_used" | "temporary";

const BENEFIT_KEYS: Array<{ icon: LucideIcon; titleKey: string; descKey: string }> = [
  { icon: Banknote, titleKey: "billingUpgrade.benefit_bulk_title", descKey: "billingUpgrade.benefit_bulk_desc" },
  { icon: BellRing, titleKey: "billingUpgrade.benefit_reminders_title", descKey: "billingUpgrade.benefit_reminders_desc" },
  { icon: FileText, titleKey: "billingUpgrade.benefit_receipts_title", descKey: "billingUpgrade.benefit_receipts_desc" },
  { icon: Clock, titleKey: "billingUpgrade.benefit_time_title", descKey: "billingUpgrade.benefit_time_desc" },
];

function subtitleKeyForReason(reason: UpgradeReason): string {
  switch (reason) {
    case "properties_limit":
      return "billingUpgrade.subtitle_properties_limit";
    case "pro_insight":
      return "billingUpgrade.subtitle_pro_insight";
    case "advanced_feature":
      return "billingUpgrade.subtitle_advanced_feature";
    default:
      return "billingUpgrade.subtitle_generic";
  }
}

export default function UpgradeModal() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<UpgradeReason>("generic");
  const [ctx, setCtx] = useState<UpgradeContext>({});
  const [trialUiError, setTrialUiError] = useState<TrialUiError | null>(null);
  const [trialActionLoading, setTrialActionLoading] = useState(false);

  useEffect(() => {
    return subscribeUpgrade((r, c) => {
      setReason(r);
      setCtx(c);
      setOpen(true);
      void track("billing.paywall_opened", { feature_gate: r });
    });
  }, []);

  useEffect(() => {
    if (!open) {
      setTrialUiError(null);
      setTrialActionLoading(false);
    }
  }, [open]);

  const { trial } = usePlan();

  /** Paiement réel non branché : rafraîchit le plan serveur + message honnête (pas d’« upgrade » instantané). */
  const handlePaidSubscriptionSoon = () => {
    toast.info(t("billingUpgrade.toastPaidSubscriptionSoon"));
    void setPlan("free");
    setOpen(false);
  };

  const handleStartTrial = () => {
    void (async () => {
      setTrialActionLoading(true);
      setTrialUiError(null);
      const res = await startTrial();
      setTrialActionLoading(false);
      if (res.ok) {
        void track("billing.trial_started", { trial_duration_days: TRIAL_DURATION_DAYS });
        toast.success(t("billingUpgrade.trialStarted", { days: TRIAL_DURATION_DAYS }));
        setOpen(false);
        return;
      }
      const deniedBucket =
        res.error === "TRIAL_ALREADY_USED"
          ? "trial_already_used"
          : res.error === "NOT_AUTHENTICATED"
            ? "not_authenticated"
            : "unknown";
      void track("billing.trial_denied", { error_bucket: deniedBucket });
      if (res.error === "TRIAL_ALREADY_USED") {
        setTrialUiError("already_used");
        return;
      }
      setTrialUiError("temporary");
      toast(t("billingUpgrade.toastTrialTemporaryNote"), { duration: 2200 });
    })();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md overflow-hidden rounded-2xl p-0 sm:max-w-md">
        <AnimatePresence mode="wait">
          {open && (
            <motion.div
              key={reason}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            >
              {/* Premium gradient header */}
              <div className="relative overflow-hidden bg-gradient-to-br from-primary/15 via-primary/5 to-background px-6 pb-5 pt-6">
                <div
                  aria-hidden
                  className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-primary/20 blur-3xl"
                />
                <motion.div
                  initial={{ scale: 0.85, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: 0.05, duration: 0.35, ease: "easeOut" }}
                  className="relative mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-primary/70 text-primary-foreground shadow-lg shadow-primary/30"
                >
                  <Sparkles className="h-6 w-6" />
                </motion.div>

                <DialogHeader className="relative space-y-1.5 text-left">
                  <DialogTitle className="text-xl font-semibold tracking-tight">
                    {t("billingUpgrade.title")}
                  </DialogTitle>
                  <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
                    {t(subtitleKeyForReason(reason))}
                  </DialogDescription>
                </DialogHeader>

                {ctx.valuePreview && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.18 }}
                    className="relative mt-3 inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-3 py-1 text-xs font-semibold text-success"
                  >
                    <TrendingUp className="h-3.5 w-3.5" />
                    {t("billingUpgrade.valuePreviewLabel", { preview: ctx.valuePreview })}
                  </motion.div>
                )}
              </div>

              {/* Benefits */}
              <div className="space-y-2.5 px-6 py-5">
                {BENEFIT_KEYS.map((b, i) => (
                  <motion.div
                    key={b.titleKey}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.1 + i * 0.05, duration: 0.25 }}
                    className="flex items-start gap-3 rounded-xl border border-border/60 bg-card p-3"
                  >
                    <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                      <b.icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-sm font-semibold leading-tight">
                        {t(b.titleKey)}
                        <Check className="h-3.5 w-3.5 text-success" />
                      </div>
                      <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                        {t(b.descKey)}
                      </p>
                    </div>
                  </motion.div>
                ))}
              </div>

              {/* CTAs */}
              <div className="flex flex-col gap-2 border-t border-border/60 bg-muted/30 px-6 py-4">
                <SocialProof variant="stack" className="mb-1" />
                {trial.canStart && !trialUiError && (
                  <p className="text-center text-[11px] leading-snug text-muted-foreground">
                    {t("billingUpgrade.trialImmediateHint")}
                  </p>
                )}
                {trial.canStart && trialUiError === "already_used" && (
                  <p className="text-center text-[11px] leading-snug text-muted-foreground">
                    {t("billingUpgrade.paidSoonHint")}
                  </p>
                )}
                {!trial.canStart && (
                  <p className="text-center text-[11px] leading-snug text-muted-foreground">
                    {t("billingUpgrade.paidSoonHint")}
                  </p>
                )}
                {trial.canStart ? (
                  <div
                    className={
                      trialUiError
                        ? "flex flex-col gap-4"
                        : "flex flex-col gap-2"
                    }
                  >
                    {trialUiError === "temporary" && (
                      <motion.div
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.22 }}
                        role="alert"
                        className="flex gap-3 rounded-xl border border-border/70 bg-muted/35 px-3.5 py-3.5 text-left"
                      >
                        <span className="mt-0.5 grid h-8 w-8 flex-shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                          <AlertCircle className="h-4 w-4" aria-hidden />
                        </span>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                          {t("billingUpgrade.trialErrorTemporaryMessage")}
                        </p>
                      </motion.div>
                    )}
                    {trialUiError === "already_used" && (
                      <motion.div
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.24 }}
                        role="status"
                        className="rounded-xl border border-border/80 bg-gradient-to-b from-muted/50 to-muted/20 px-4 py-3.5 text-left shadow-sm"
                      >
                        <p className="text-sm font-semibold tracking-tight text-foreground">
                          {t("billingUpgrade.trialErrorAlreadyUsedTitle")}
                        </p>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                          {t("billingUpgrade.trialErrorAlreadyUsedDesc")}
                        </p>
                      </motion.div>
                    )}
                    {trialUiError === "already_used" ? (
                      <Button
                        type="button"
                        disabled
                        aria-disabled
                        className="h-11 w-full cursor-not-allowed rounded-xl bg-muted text-muted-foreground opacity-90"
                      >
                        <Sparkles className="mr-2 h-4 w-4 opacity-50" aria-hidden />
                        {t("billingUpgrade.ctaTrialAlreadyUsed")}
                      </Button>
                    ) : trialUiError === "temporary" ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleStartTrial}
                        disabled={trialActionLoading}
                        className="h-10 w-full rounded-xl border-border/70 font-normal text-muted-foreground shadow-none transition hover:bg-muted/50 hover:text-foreground disabled:opacity-60"
                      >
                        {t("billingUpgrade.ctaRetryTrial")}
                      </Button>
                    ) : (
                      <Button
                        onClick={handleStartTrial}
                        disabled={trialActionLoading}
                        className="h-11 w-full rounded-xl bg-gradient-to-r from-primary to-primary/85 text-primary-foreground shadow-md shadow-primary/20 transition hover:shadow-lg hover:shadow-primary/30 disabled:opacity-70"
                      >
                        <Sparkles className="mr-2 h-4 w-4" />
                        {t("billingUpgrade.ctaStartTrial", { days: TRIAL_DURATION_DAYS })}
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={handlePaidSubscriptionSoon}
                      className="text-xs font-normal text-muted-foreground/65 underline-offset-2 transition hover:text-muted-foreground/90 hover:underline"
                    >
                      {t("billingUpgrade.ctaBillingSoon")}
                    </button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handlePaidSubscriptionSoon}
                    className="h-11 w-full rounded-xl border-border/80"
                  >
                    {t("billingUpgrade.ctaPaidSubscriptionSoon")}
                  </Button>
                )}
                <button
                  onClick={() => setOpen(false)}
                  className="text-xs font-medium text-muted-foreground transition hover:text-foreground"
                >
                  {t("billingUpgrade.ctaLater")}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </DialogContent>
    </Dialog>
  );
}

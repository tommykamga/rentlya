/**
 * UX RULE — SWIPE FIRST
 * Les actions critiques doivent être faisables sans ouvrir de menu.
 *
 * Mobile-first wrapper qui ajoute un geste de swipe à une carte :
 *  → swipe droite : action primaire (ex: Encaisser)
 *  ← swipe gauche : action secondaire (ex: Relancer)
 *
 * Desktop : le geste reste disponible (drag souris) mais les boutons
 * existants restent visibles dans children — aucun fallback à gérer.
 */
import { useEffect, useState, type ReactNode } from "react";
import { motion, useMotionValue, useTransform, type PanInfo } from "framer-motion";
import { Check } from "lucide-react";
import { useTranslation } from "@/contexts/I18nContext";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Detect a coarse pointer (touch device) — desktop keeps the classic button fallback. */
function useIsTouchDevice() {
  const [isTouch, setIsTouch] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(pointer: coarse)");
    const update = () => setIsTouch(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);
  return isTouch;
}

const THRESHOLD = 80;

export type SwipeAction = {
  label: string;
  icon: ReactNode;
  /** classes tailwind pour la couleur de fond du rail (ex: "bg-emerald-600") */
  bg: string;
  onTrigger: () => void | Promise<void>;
  /** Si défini et > 0, demande confirmation native avant déclenchement. */
  confirmAmount?: number;
  /** label de confirmation (ex: "Encaisser 1 200 €") */
  confirmLabel?: string;
};

type Props = {
  children: ReactNode;
  rightAction?: SwipeAction; // déclenchée en swipant vers la droite
  leftAction?: SwipeAction; // déclenchée en swipant vers la gauche
  disabled?: boolean;
};

const HIGH_AMOUNT_LIMIT = 300_000;

function vibrate(ms: number) {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.(ms);
    }
  } catch {
    /* noop */
  }
}

export default function SwipeableCard({ children, rightAction, leftAction, disabled }: Props) {
  const { t } = useTranslation();
  const isTouch = useIsTouchDevice();
  // Desktop = no swipe (les boutons existants restent l'unique chemin d'action)
  const swipeEnabled = isTouch && !disabled && (!!rightAction || !!leftAction);
  const x = useMotionValue(0);
  const [done, setDone] = useState(false);
  const [pendingSwipe, setPendingSwipe] = useState<SwipeAction | null>(null);

  // Opacité des rails sous la carte (preview pendant swipe)
  const rightOpacity = useTransform(x, [0, THRESHOLD], [0, 1]);
  const leftOpacity = useTransform(x, [-THRESHOLD, 0], [1, 0]);
  // Scale de l'icône au passage du seuil
  const rightScale = useTransform(x, [0, THRESHOLD], [0.6, 1]);
  const leftScale = useTransform(x, [-THRESHOLD, 0], [1, 0.6]);

  const runTrigger = async (action: SwipeAction) => {
    vibrate(20);
    setDone(true);
    try {
      await action.onTrigger();
    } finally {
      setTimeout(() => setDone(false), 600);
    }
  };

  const trigger = async (action: SwipeAction) => {
    if (
      action.confirmAmount != null &&
      action.confirmAmount >= HIGH_AMOUNT_LIMIT &&
      typeof window !== "undefined"
    ) {
      setPendingSwipe(action);
      return;
    }
    await runTrigger(action);
  };

  const handleDragEnd = (_e: unknown, info: PanInfo) => {
    if (disabled) return;
    if (info.offset.x > THRESHOLD && rightAction) {
      void trigger(rightAction);
    } else if (info.offset.x < -THRESHOLD && leftAction) {
      void trigger(leftAction);
    }
    // sinon : framer-motion remet automatiquement à 0 via dragSnapToOrigin
  };

  // Desktop : pas de rails, pas de drag — comportement strictement identique à avant.
  if (!swipeEnabled) {
    return <div className="relative">{children}</div>;
  }

  return (
    <>
    <AlertDialog
      open={!!pendingSwipe}
      onOpenChange={(open) => {
        if (!open) setPendingSwipe(null);
      }}
    >
      <AlertDialogContent className="max-w-md rounded-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {pendingSwipe?.confirmLabel ?? t("actionCenter.highAmountSwipeTitle")}
          </AlertDialogTitle>
          <AlertDialogDescription>{t("actionCenter.highAmountSwipeDescription")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
          <AlertDialogCancel className="mt-0 min-h-11 w-full rounded-xl sm:w-auto">
            {t("common.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            className="min-h-11 w-full rounded-xl sm:w-auto"
            onClick={(e) => {
              e.preventDefault();
              const a = pendingSwipe;
              setPendingSwipe(null);
              if (a) void runTrigger(a);
            }}
          >
            {t("common.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <div className="relative overflow-hidden rounded-lg">
      {/* Rail droite (apparait quand on swipe →) */}
      {rightAction && (
        <motion.div
          style={{ opacity: rightOpacity }}
          className={`pointer-events-none absolute inset-y-0 left-0 flex w-full items-center justify-start pl-6 ${rightAction.bg} text-white`}
          aria-hidden
        >
          <motion.div style={{ scale: rightScale }} className="flex items-center gap-2 text-sm font-semibold">
            {rightAction.icon}
            {rightAction.label}
          </motion.div>
        </motion.div>
      )}
      {/* Rail gauche (apparait quand on swipe ←) */}
      {leftAction && (
        <motion.div
          style={{ opacity: leftOpacity }}
          className={`pointer-events-none absolute inset-y-0 right-0 flex w-full items-center justify-end pr-6 ${leftAction.bg} text-white`}
          aria-hidden
        >
          <motion.div style={{ scale: leftScale }} className="flex items-center gap-2 text-sm font-semibold">
            {leftAction.icon}
            {leftAction.label}
          </motion.div>
        </motion.div>
      )}

      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.4}
        dragSnapToOrigin
        dragTransition={{ bounceStiffness: 300, bounceDamping: 30 }}
        style={{ x }}
        onDragEnd={handleDragEnd}
        // touch-pan-y laisse le scroll vertical libre — pas de blocage
        className="relative touch-pan-y"
        whileTap={{ cursor: "grabbing" }}
      >
        {children}
      </motion.div>

      {/* Overlay succès */}
      {done && (
        <div className="pointer-events-none absolute inset-0 flex animate-fade-in items-center justify-center rounded-lg bg-emerald-600/90 text-white">
          <Check className="h-7 w-7 animate-scale-in" />
        </div>
      )}
    </div>
    </>
  );
}

import { useEffect, useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Loader2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useEntity, type Entity } from "@/contexts/EntityContext";
import { useTranslation } from "@/contexts/I18nContext";
import {
  deleteEntity,
  getEntityDependencyCounts,
  hasBlockingDependencies,
  type BlockingCounts,
} from "@/lib/entities/deleteEntity";

interface Props {
  entity: Entity | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after a successful deletion, before the context refreshes. */
  onDeleted?: (deletedId: string) => void;
}

export default function DeleteEntityDialog({ entity, open, onOpenChange, onDeleted }: Props) {
  const { user } = useAuth();
  const { entities, refresh, setCurrentEntityId } = useEntity();
  const { t } = useTranslation();

  const [checking, setChecking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [counts, setCounts] = useState<BlockingCounts>({});

  const blocked = hasBlockingDependencies(counts);
  const isLast = entities.length <= 1;
  const isOwner = entity?.role === "owner";

  // Load dependency counts whenever the dialog opens for an entity.
  useEffect(() => {
    let cancelled = false;
    if (!open || !entity) return;
    setCounts({});
    setChecking(true);
    getEntityDependencyCounts(entity.id)
      .then((c) => { if (!cancelled) setCounts(c); })
      .finally(() => { if (!cancelled) setChecking(false); });
    return () => { cancelled = true; };
  }, [open, entity]);

  const handleConfirm = async () => {
    if (!entity || !user) return;
    setDeleting(true);
    const res = await deleteEntity({
      entityId: entity.id,
      userId: user.id,
      totalEntitiesForUser: entities.length,
      isOwner: !!isOwner,
    });
    setDeleting(false);

    if (res.ok !== true) {
      const reason = res.reason;
      const msg =
        reason === "not_owner" ? t("entities.delete.errorNotOwner")
        : reason === "last_entity" ? t("entities.delete.errorLast")
        : reason === "has_dependencies" ? t("entities.delete.errorHasData")
        : (res.message ?? t("entities.delete.errorGeneric"));
      toast.error(msg);
      return;
    }

    toast.success(t("entities.delete.success"));
    const deletedId = entity.id;
    onOpenChange(false);
    onDeleted?.(deletedId);

    // Re-select another entity (or push to onboarding if none remain).
    const next = entities.find((e) => e.id !== deletedId);
    if (next) setCurrentEntityId(next.id);
    await refresh();
  };

  const depList = Object.entries(counts)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([k, n]) => `${n} ${t(`entities.delete.dep.${k}`)}`);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <div className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full bg-danger/10 text-danger">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <AlertDialogTitle className="text-center">
            {t("entities.delete.title")}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-center">
            {entity?.name ? (
              <span className="block font-semibold text-foreground mb-1">{entity.name}</span>
            ) : null}
            {checking
              ? t("entities.delete.checking")
              : isLast
              ? t("entities.delete.errorLast")
              : blocked
              ? t("entities.delete.bodyHasData")
              : t("entities.delete.body")}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {!checking && blocked && depList.length > 0 && (
          <ul className="mt-1 space-y-1 rounded-lg border border-border/60 bg-muted/40 p-3 text-xs text-muted-foreground">
            {depList.map((line) => (
              <li key={line} className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                {line}
              </li>
            ))}
          </ul>
        )}

        <AlertDialogFooter className="flex-col-reverse gap-2 sm:flex-row">
          <AlertDialogCancel disabled={deleting} className="mt-0">
            {t("common.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => { e.preventDefault(); handleConfirm(); }}
            disabled={deleting || checking || blocked || isLast || !isOwner}
            className="bg-danger text-danger-foreground hover:bg-danger/90"
          >
            {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("entities.delete.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

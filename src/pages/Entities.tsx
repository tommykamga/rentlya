import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import { useNavigate } from "react-router-dom";
import { countryFlag } from "@/lib/format";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/contexts/I18nContext";
import { useState } from "react";
import DeleteEntityDialog from "@/components/entities/DeleteEntityDialog";
import type { Entity } from "@/contexts/EntityContext";

export default function Entities() {
  const { entities } = useEntity();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [target, setTarget] = useState<Entity | null>(null);

  const handleDeleted = () => {
    // If no entity remains accessible, push the user to onboarding.
    if (entities.length <= 1) navigate("/onboarding", { replace: true });
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t("entities.title")} back onAdd={() => navigate("/entities/new")} />
      <ul className="space-y-2">
        {entities.map((e) => {
          const canDelete = e.role === "owner";
          return (
            <li key={e.id} className="card-surface p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{countryFlag(e.country)} {e.name}</div>
                  <div className="text-xs text-muted-foreground capitalize">{e.type} • {e.currency}</div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <span className="stat-pill bg-primary-soft text-primary capitalize">{e.role}</span>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setTarget(e)}
                      aria-label={t("entities.delete.action")}
                      className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-danger/10 hover:text-danger transition"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <Button onClick={() => navigate("/entities/new")} className="w-full rounded-xl">
        <Plus className="mr-1 h-4 w-4" />{t("entities.newEntity")}
      </Button>

      <DeleteEntityDialog
        entity={target}
        open={!!target}
        onOpenChange={(o) => { if (!o) setTarget(null); }}
        onDeleted={handleDeleted}
      />
    </div>
  );
}

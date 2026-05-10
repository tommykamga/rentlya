import { ReactNode } from "react";
import { ChevronLeft, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/contexts/I18nContext";

type Props = {
  title: string;
  subtitle?: string;
  back?: boolean;
  onAdd?: () => void;
  addLabel?: string;
  /** Bouton « Nouveau » plus discret quand le CTA principal est dans le contenu (empty state). */
  addButtonVariant?: "default" | "outline";
  right?: ReactNode;
};

export default function PageHeader({
  title,
  subtitle,
  back,
  onAdd,
  addLabel,
  addButtonVariant = "default",
  right,
}: Props) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  return (
    <div className="mb-5 flex items-start justify-between gap-3">
      <div className="flex items-start gap-2">
        {back && (
          <Button variant="ghost" size="icon" className="h-9 w-9 -ml-2" onClick={() => navigate(-1)} aria-label={t("common.back")}>
            <ChevronLeft className="h-5 w-5" />
          </Button>
        )}
        <div>
          <h1 className="text-2xl font-bold leading-tight">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {right}
        {onAdd && (
          <Button
            type="button"
            variant={addButtonVariant === "outline" ? "outline" : "default"}
            onClick={onAdd}
            size="sm"
            className={
              addButtonVariant === "outline"
                ? "rounded-xl border-border/70 font-medium text-muted-foreground shadow-none hover:bg-muted/40 hover:text-foreground"
                : "rounded-xl shadow-soft"
            }
          >
            <Plus className="mr-1 h-4 w-4" /> {addLabel ?? t("common.new")}
          </Button>
        )}
      </div>
    </div>
  );
}

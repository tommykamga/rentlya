import { Link } from "react-router-dom";
import { Check, Building2, Users, FileText, Receipt, ChevronRight, Sparkles } from "lucide-react";
import { Progress } from "@/components/ui/progress";

export interface ActivationState {
  hasProperty: boolean;
  hasTenant: boolean;
  hasLease: boolean;
  hasPayment: boolean;
}

interface ActivationChecklistProps {
  state: ActivationState;
}

const STEPS = [
  { key: "hasProperty", label: "Ajouter un bien", href: "/properties/new", icon: Building2 },
  { key: "hasTenant", label: "Ajouter un locataire", href: "/tenants", icon: Users },
  { key: "hasLease", label: "Créer un bail", href: "/leases", icon: FileText },
  { key: "hasPayment", label: "Enregistrer un paiement", href: "/receipts", icon: Receipt },
] as const;

export function ActivationChecklist({ state }: ActivationChecklistProps) {
  const done = STEPS.filter((s) => state[s.key]).length;
  const total = STEPS.length;
  const percent = Math.round((done / total) * 100);

  // Hide when fully activated
  if (done === total) return null;

  return (
    <div className="card-surface p-4 animate-fade-in">
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl bg-gradient-primary text-primary-foreground shadow-elevated">
          <Sparkles className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">
            Vous êtes configuré à {percent}%
          </div>
          <div className="text-xs text-muted-foreground">
            Encore {total - done} étape{total - done > 1 ? "s" : ""} pour démarrer.
          </div>
        </div>
      </div>

      <Progress value={percent} className="mt-3 h-1.5" />

      <ul className="mt-3 space-y-1">
        {STEPS.map((s) => {
          const isDone = state[s.key];
          const Icon = s.icon;
          return (
            <li key={s.key}>
              <Link
                to={s.href}
                className={`flex items-center gap-3 rounded-lg p-2 transition-all duration-200 ${
                  isDone ? "opacity-60" : "hover:bg-muted/50 active:scale-[0.99]"
                }`}
              >
                <span
                  className={`grid h-7 w-7 flex-shrink-0 place-items-center rounded-full ${
                    isDone
                      ? "bg-success text-success-foreground"
                      : "bg-primary-soft text-primary"
                  }`}
                >
                  {isDone ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                </span>
                <span
                  className={`flex-1 text-sm ${
                    isDone ? "line-through text-muted-foreground" : "font-medium"
                  }`}
                >
                  {s.label}
                </span>
                {!isDone && (
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default ActivationChecklist;

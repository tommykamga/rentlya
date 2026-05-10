import { AlertTriangle, CheckCircle2 } from "lucide-react";

interface DashboardNarrativeProps {
  hasIssues: boolean;
  issuesCount?: number;
}

export function DashboardNarrative({ hasIssues, issuesCount }: DashboardNarrativeProps) {
  return (
    <div
      className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm animate-fade-in ${
        hasIssues
          ? "bg-warning/10 text-warning-foreground border border-warning/20"
          : "bg-success/10 text-success-foreground border border-success/20"
      }`}
    >
      {hasIssues ? (
        <AlertTriangle className="h-4 w-4 flex-shrink-0 text-warning" />
      ) : (
        <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-success" />
      )}
      <span className="font-medium">
        {hasIssues
          ? issuesCount && issuesCount > 0
            ? `Vous avez ${issuesCount} action${issuesCount > 1 ? "s" : ""} à traiter`
            : "Vous avez des actions à traiter"
          : "Tout est sous contrôle"}
      </span>
    </div>
  );
}

export default DashboardNarrative;

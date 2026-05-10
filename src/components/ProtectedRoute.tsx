import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useEntity } from "@/contexts/EntityContext";
import { Loader2 } from "lucide-react";

interface Props {
  children: JSX.Element;
  /**
   * If true, this route is the onboarding screen. We then ALSO check that the
   * user has zero entities — otherwise we send them back to the dashboard so
   * the onboarding never becomes a public/default home for users with data.
   */
  requireNoEntity?: boolean;
}

export default function ProtectedRoute({ children, requireNoEntity = false }: Props) {
  const { user, loading: authLoading } = useAuth();
  const { entities, loading: entitiesLoading } = useEntity();
  const loc = useLocation();

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }
  if (!user) return <Navigate to="/auth" replace state={{ from: loc }} />;

  // Onboarding guard: once the user has at least one entity, the onboarding
  // screen must NOT be reachable manually — push them to the real dashboard.
  if (requireNoEntity) {
    if (entitiesLoading) {
      return (
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      );
    }
    if (entities.length > 0) return <Navigate to="/" replace />;
  }

  return children;
}

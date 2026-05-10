import { Navigate } from "react-router-dom";

/**
 * Route historique `/inbox` — redirige vers le centre opérationnel unifié (`/alerts`).
 * L’UI et le vocabulaire produit utilisent désormais « Actions ».
 */
export default function Inbox() {
  return <Navigate to="/alerts" replace />;
}

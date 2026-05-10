import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { EntityProvider } from "@/contexts/EntityContext";
import { I18nProvider } from "@/contexts/I18nContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import AppLayout from "@/components/AppLayout";
import Auth from "./pages/Auth";
import ResetPassword from "./pages/ResetPassword";
import Onboarding from "./pages/Onboarding";
import Dashboard from "./pages/Dashboard";
import Properties from "./pages/Properties";
import PropertyNew from "./pages/PropertyNew";
import PropertyDetail from "./pages/PropertyDetail";
import PropertyEdit from "./pages/PropertyEdit";
import PropertyPerformance from "./pages/PropertyPerformance";
import Tenants from "./pages/Tenants";
import TenantDetail from "./pages/TenantDetail";
import Leases from "./pages/Leases";
import LeaseEdit from "./pages/LeaseEdit";
import Finances from "./pages/Finances";
import Documents from "./pages/Documents";
import Receipts from "./pages/Receipts";
import ShortTerm from "./pages/ShortTerm";
import Users from "./pages/Users";
import Entities from "./pages/Entities";
import EntityNew from "./pages/EntityNew";
import Archives from "./pages/Archives";
import More from "./pages/More";
import Exports from "./pages/Exports";
import Forecast from "./pages/Forecast";
import Settings from "./pages/Settings";
import Contact from "./pages/Contact";
import NotFound from "./pages/NotFound";
import Alerts from "./pages/Alerts";
import Inbox from "./pages/Inbox";
import Reminders from "./pages/Reminders";
import BulkReceipts from "./pages/BulkReceipts";
import InviteAccept from "./pages/InviteAccept";
import UpgradeModal from "@/components/billing/UpgradeModal";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <UpgradeModal />
      <BrowserRouter>
        <I18nProvider>
          <AuthProvider>
            <EntityProvider>
              <Routes>
                <Route path="/auth" element={<Auth />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/invite/:token" element={<ProtectedRoute><InviteAccept /></ProtectedRoute>} />
                <Route path="/onboarding" element={<ProtectedRoute requireNoEntity><Onboarding /></ProtectedRoute>} />
                <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/properties" element={<Properties />} />
                  <Route path="/properties/new" element={<PropertyNew />} />
                  <Route path="/properties/:id" element={<PropertyDetail />} />
                  <Route path="/properties/:id/edit" element={<PropertyEdit />} />
                  <Route path="/properties/:id/performance" element={<PropertyPerformance />} />
                  <Route path="/tenants" element={<Tenants />} />
                  <Route path="/tenants/:id" element={<TenantDetail />} />
                  <Route path="/leases" element={<Leases />} />
                  <Route path="/leases/:id/edit" element={<LeaseEdit />} />
                  <Route path="/finances" element={<Finances />} />
                  <Route path="/documents" element={<Documents />} />
                  <Route path="/receipts" element={<Receipts />} />
                  <Route path="/short-term" element={<ShortTerm />} />
                  <Route path="/users" element={<Users />} />
                  <Route path="/entities" element={<Entities />} />
                  <Route path="/entities/new" element={<EntityNew />} />
                  <Route path="/archives" element={<Archives />} />
                  <Route path="/more" element={<More />} />
                  <Route path="/exports" element={<Exports />} />
                  <Route path="/forecast" element={<Forecast />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/contact" element={<Contact />} />
                  <Route path="/alerts" element={<Alerts />} />
                  <Route path="/inbox" element={<Inbox />} />
                  <Route path="/reminders" element={<Reminders />} />
                  <Route path="/bulk-receipts" element={<BulkReceipts />} />
                </Route>
                <Route path="/login" element={<Navigate to="/auth" replace />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </EntityProvider>
          </AuthProvider>
        </I18nProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;

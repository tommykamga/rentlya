import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initAnalyticsProviderFromEnv } from "@/lib/analytics/bootstrap";

void (async () => {
  await initAnalyticsProviderFromEnv();
  createRoot(document.getElementById("root")!).render(<App />);
})();

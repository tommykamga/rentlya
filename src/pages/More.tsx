import { Link } from "react-router-dom";
import PageHeader from "@/components/PageHeader";
import {
  Users, FileText, Archive, UserCog, Settings, Mail, BedDouble, ReceiptText, Layers, Download, TrendingUp, Send,
  Files, ListTodo, BellRing,
} from "lucide-react";
import { useTranslation } from "@/contexts/I18nContext";

export default function More() {
  const { t } = useTranslation();
  const sections = [
    { group: t("more.operations"), items: [
      { to: "/tenants", icon: Users, label: t("more.tenants") },
      { to: "/leases", icon: FileText, label: t("more.leases") },
      { to: "/short-term", icon: BedDouble, label: t("more.shortTerm") },
      { to: "/receipts", icon: ReceiptText, label: t("more.receipts") },
      { to: "/bulk-receipts", icon: Send, label: t("more.bulkReceipts") },
      { to: "/documents", icon: Files, label: t("more.documents") },
      { to: "/exports", icon: Download, label: t("more.exports") },
      { to: "/forecast", icon: TrendingUp, label: t("forecast.navLabel") },
      { to: "/alerts", icon: ListTodo, label: t("more.actions") },
      { to: "/reminders", icon: BellRing, label: t("reminders.title") },
    ]},
    { group: t("more.organization"), items: [
      { to: "/entities", icon: Layers, label: t("more.entities") },
      { to: "/users", icon: UserCog, label: t("more.team") },
      { to: "/archives", icon: Archive, label: t("more.archives") },
    ]},
    { group: t("more.app"), items: [
      { to: "/settings", icon: Settings, label: t("more.settings") },
      { to: "/contact", icon: Mail, label: t("more.contact") },
    ]},
  ];

  return (
    <div className="space-y-5">
      <PageHeader title={t("more.title")} />
      {sections.map((s) => (
        <section key={s.group}>
          <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{s.group}</h2>
          <ul className="card-surface divide-y divide-border/60 overflow-hidden">
            {s.items.map((it) => (
              <li key={it.to}>
                <Link to={it.to} className="flex items-center gap-3 p-4 transition hover:bg-muted/50">
                  <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary-soft text-primary">
                    <it.icon className="h-4.5 w-4.5"/>
                  </div>
                  <span className="flex-1 font-medium">{it.label}</span>
                  <span className="text-muted-foreground">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { DashboardOverview } from "@/types";

const NAV_ITEMS = [
  { to: "/dashboard", icon: "📊", label: "Dashboard" },
  { to: "/invoices", icon: "🧾", label: "Faturas" },
  { to: "/categories", icon: "📋", label: "Categorias" },
  { to: "/savings", icon: "🐷", label: "Porquinhos", alertKey: "goals_near_completion" as const },
  { to: "/debts", icon: "💳", label: "Dívidas", alertKey: "physical_debts_due_soon" as const },
  { to: "/income", icon: "💰", label: "Receitas" },
  { to: "/settings", icon: "⚙️", label: "Ajustes", alertKey: "backup_reminder" as const },
] as const;

interface SidebarProps {
  onClose?: () => void;
}

export function Sidebar({ onClose }: SidebarProps = {}) {
  const { location } = useRouterState();
  const pathname = location.pathname;

  const overviewQ = useQuery({
    queryKey: ["dashboard-overview"],
    queryFn: async () => (await api.get<DashboardOverview>("/dashboard/summary")).data,
    staleTime: 60_000,
  });
  const alerts = overviewQ.data?.alerts;

  const debtAlert =
    (alerts?.physical_debts_due_soon ?? 0) + (alerts?.legal_debts_due_soon ?? 0) > 0;

  const needsBackupReminder = (() => {
    if (typeof window === "undefined") return false;
    const last = localStorage.getItem("last_backup_at");
    if (!last) return true;
    const diffDays = (Date.now() - new Date(last).getTime()) / (1000 * 60 * 60 * 24);
    return Number.isNaN(diffDays) || diffDays >= 14;
  })();

  function hasAlert(key?: string) {
    if (!key) return false;
    if (key === "backup_reminder") return needsBackupReminder;
    if (!alerts) return false;
    return (alerts[key as keyof typeof alerts] ?? 0) > 0;
  }

  return (
    <>
      {/* ── Desktop Sidebar ─────────────────────────────────────────────── */}
      <aside className="hidden md:flex flex-col w-56 min-h-screen border-r-2 border-border-brut bg-bg-card fixed left-0 top-0 z-40">
        <div className="font-display text-xl font-bold uppercase tracking-tight p-5 border-b-2 border-border-brut">
          <span style={{ color: "#F5D800" }}>Lupa</span>
          <span style={{ color: "#F0F0F0" }}>Finanças</span>
        </div>
        <nav className="flex flex-col gap-1 p-3 flex-1">
          {NAV_ITEMS.map((item) => {
            const active = pathname.startsWith(item.to);
            const showAlert = item.to === "/debts" ? debtAlert : hasAlert(item.alertKey as any);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={onClose}
                className={[
                  "flex items-center gap-3 px-3 py-2.5 font-display font-bold uppercase text-xs tracking-wider transition-all relative",
                  active
                    ? "bg-accent-yellow text-bg-base border-l-4 border-bg-base"
                    : "text-text-muted hover:text-text-primary hover:bg-bg-base",
                ].join(" ")}
              >
                <span className="text-base">{item.icon}</span>
                <span>{item.label}</span>
                {showAlert && (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 w-2 h-2 bg-accent-red" />
                )}
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* ── Mobile Bottom Nav — todos os 5 itens ───────────────────────── */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-bg-card border-t-2 border-border-brut flex">
        {NAV_ITEMS.map((item) => {
          const active = pathname.startsWith(item.to);
          const showAlert = item.to === "/debts" ? debtAlert : hasAlert(item.alertKey as any);
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={onClose}
              className={[
                "flex-1 flex flex-col items-center justify-center py-2 gap-0.5 relative min-w-0",
                active ? "bg-accent-yellow text-bg-base" : "text-text-muted",
              ].join(" ")}
            >
              <span className="text-base leading-none">{item.icon}</span>
              <span className="font-display font-bold uppercase text-[8px] tracking-wide leading-none truncate w-full text-center px-0.5">
                {item.label}
              </span>
              {showAlert && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-accent-red" />
              )}
            </Link>
          );
        })}
      </nav>
    </>
  );
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-bg-base">
      <Sidebar />
      {/* pb-16 garante que o conteúdo não fica atrás do bottom nav no mobile */}
      <main className="md:ml-56 pb-16 md:pb-0">{children}</main>
    </div>
  );
}
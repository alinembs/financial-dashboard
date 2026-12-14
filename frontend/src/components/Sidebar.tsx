import { useState, type ComponentType } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useAppTheme } from "@/lib/theme";
import type { DashboardOverview } from "@/types";
import {
  IconCategories,
  IconClose,
  IconDashboard,
  IconDebts,
  IconIncome,
  IconInvoices,
  IconMoon,
  IconMore,
  IconPeace,
  IconSavings,
  IconSettings,
  IconSun,
} from "@/components/ui/Icons";
import { BrandLogo } from "@/components/ui/BrandLogo";

interface NavItem {
  to: string;
  label: string;
  Icon: ComponentType<{ size?: number }>;
  alertKey?: "goals_near_completion" | "physical_debts_due_soon" | "backup_reminder";
}

const DESKTOP_ITEMS: NavItem[] = [
  { to: "/dashboard", label: "Início", Icon: IconDashboard },
  { to: "/invoices", label: "Faturas", Icon: IconInvoices },
  { to: "/income", label: "Receitas", Icon: IconIncome },
  { to: "/debts", label: "Dívidas", Icon: IconDebts, alertKey: "physical_debts_due_soon" },
  { to: "/savings", label: "Porquinhos", Icon: IconSavings, alertKey: "goals_near_completion" },
  { to: "/categories", label: "Cartões e Categorias", Icon: IconCategories },
  { to: "/paz-financeira", label: "Paz financeira", Icon: IconPeace },
  { to: "/settings", label: "Ajustes", Icon: IconSettings, alertKey: "backup_reminder" },
];

const MOBILE_PRIMARY: NavItem[] = [
  { to: "/dashboard", label: "Início", Icon: IconDashboard },
  { to: "/invoices", label: "Faturas", Icon: IconInvoices },
  { to: "/income", label: "Receitas", Icon: IconIncome },
  { to: "/debts", label: "Dívidas", Icon: IconDebts, alertKey: "physical_debts_due_soon" },
];

const MOBILE_MORE: NavItem[] = [
  { to: "/savings", label: "Porquinhos", Icon: IconSavings, alertKey: "goals_near_completion" },
  { to: "/categories", label: "Cartões e Categorias", Icon: IconCategories },
  { to: "/paz-financeira", label: "Paz financeira", Icon: IconPeace },
  { to: "/settings", label: "Ajustes e Backup", Icon: IconSettings, alertKey: "backup_reminder" },
];

export function Sidebar() {
  const { location } = useRouterState();
  const pathname = location.pathname;
  const [moreOpen, setMoreOpen] = useState(false);
  const [theme, , toggleTheme] = useAppTheme();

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

  function hasAlert(item: NavItem) {
    if (item.to === "/debts") return debtAlert;
    if (!item.alertKey) return false;
    if (item.alertKey === "backup_reminder") return needsBackupReminder;
    if (!alerts) return false;
    return (alerts[item.alertKey] ?? 0) > 0;
  }

  const isMoreActive = MOBILE_MORE.some((i) => pathname.startsWith(i.to));
  const moreHasAlert = MOBILE_MORE.some((i) => hasAlert(i));

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex flex-col w-56 min-h-screen border-r-2 border-border-brut bg-bg-card fixed left-0 top-0 z-40">
        <div className="p-4 border-b-2 border-border-brut">
          <BrandLogo size={28} />
        </div>
        <nav className="flex flex-col gap-1 p-3 flex-1">
          {DESKTOP_ITEMS.map((item) => {
            const active = pathname.startsWith(item.to);
            const showAlert = hasAlert(item);
            const Icon = item.Icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={[
                  "flex items-center gap-3 px-3 py-2.5 font-display font-bold uppercase text-xs tracking-wider transition-colors relative",
                  active
                    ? "bg-accent-yellow text-accent-yellow-fg border-2 border-border-brut"
                    : "text-text-muted hover:text-text-primary hover:bg-bg-base border-2 border-transparent",
                ].join(" ")}
              >
                <Icon size={17} />
                <span className="truncate">{item.label}</span>
                {showAlert && (
                  <span
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-2 h-2 bg-accent-red"
                    aria-label="Atenção"
                  />
                )}
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Bottom Nav — 5 itens limpos */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-bg-card border-t-2 border-border-brut grid grid-cols-5"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Navegação principal"
      >
        {MOBILE_PRIMARY.map((item) => {
          const active = pathname.startsWith(item.to);
          const showAlert = hasAlert(item);
          const Icon = item.Icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setMoreOpen(false)}
              className={[
                "flex flex-col items-center justify-center py-2.5 gap-1 relative min-h-[54px]",
                active
                  ? "bg-accent-yellow text-accent-yellow-fg"
                  : "text-text-muted active:bg-bg-base",
              ].join(" ")}
            >
              <Icon size={18} />
              <span className="font-display font-bold uppercase text-[10px] tracking-wide leading-none">
                {item.label}
              </span>
              {showAlert && (
                <span className="absolute top-1.5 right-3 w-2 h-2 bg-accent-red" />
              )}
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={[
            "flex flex-col items-center justify-center py-2.5 gap-1 relative min-h-[54px]",
            moreOpen || isMoreActive
              ? "bg-accent-yellow text-accent-yellow-fg"
              : "text-text-muted active:bg-bg-base",
          ].join(" ")}
          aria-expanded={moreOpen}
          aria-label="Mais opções"
        >
          <IconMore size={18} />
          <span className="font-display font-bold uppercase text-[10px] tracking-wide leading-none">
            Mais
          </span>
          {moreHasAlert && (
            <span className="absolute top-1.5 right-3 w-2 h-2 bg-accent-red" />
          )}
        </button>
      </nav>

      {/* Mobile Sheet do botão "Mais" */}
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-40">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setMoreOpen(false)}
            aria-hidden
          />
          <div
            className="absolute left-0 right-0 bottom-[56px] border-t-2 border-border-brut bg-bg-card p-4 space-y-2"
            style={{ marginBottom: "env(safe-area-inset-bottom)" }}
          >
            <div className="flex items-center justify-between pb-2 border-b-2 border-border-brut">
              <span className="font-display text-xs font-bold uppercase tracking-wider text-text-muted">
                Mais telas
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1 text-text-primary"
                aria-label="Fechar menu"
              >
                <IconClose size={18} />
              </button>
            </div>

            {MOBILE_MORE.map((item) => {
              const active = pathname.startsWith(item.to);
              const showAlert = hasAlert(item);
              const Icon = item.Icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMoreOpen(false)}
                  className={[
                    "flex items-center gap-3 px-3 py-3 border-2 font-display text-xs font-bold uppercase tracking-wider relative",
                    active
                      ? "bg-accent-yellow text-accent-yellow-fg border-border-brut"
                      : "bg-bg-base text-text-primary border-border-brut",
                  ].join(" ")}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                  {showAlert && (
                    <span className="ml-auto w-2 h-2 bg-accent-red" />
                  )}
                </Link>
              );
            })}

            <button
              type="button"
              onClick={toggleTheme}
              className="w-full flex items-center gap-3 px-3 py-3 border-2 border-border-brut bg-bg-base text-text-primary font-display text-xs font-bold uppercase tracking-wider"
            >
              {theme === "dark" ? <IconSun size={18} /> : <IconMoon size={18} />}
              <span>
                {theme === "dark" ? "Mudar para Claro / Papel" : "Mudar para Dark Refinado"}
              </span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-bg-base">
      <Sidebar />
      <main className="md:ml-56 pb-20 md:pb-0">{children}</main>
    </div>
  );
}

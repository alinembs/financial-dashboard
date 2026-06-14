import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { clearToken } from "@/lib/api";
import { formatMonth } from "@/lib/format";
import { Sidebar } from "@/components/Sidebar";

interface HeaderProps {
  month?: Date;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
}

export function Header({ month, onPrevMonth, onNextMonth }: HeaderProps) {
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  function logout() {
    clearToken();
    navigate({ to: "/login" });
  }
  function setting() {
    navigate({ to: "/settings" });
  }

  return (
    <>
      <header className="sticky top-0 z-40 border-b-2 border-border-brut bg-bg-base">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 items-center md:flex-row md:items-center md:justify-between md:px-6">

          {/* Logo / Menu */}
          <div className="flex items-center gap-4">
            <button
              onClick={() => setSidebarOpen(true)}
              className="font-display text-xl font-bold uppercase tracking-tight cursor-pointer bg-transparent border-none p-0 hover:opacity-80 transition-opacity"
              aria-label="Abrir menu de navegação"
            >
              <span style={{ color: "#F5D800" }}>Lupa</span>
              <span style={{ color: "#F0F0F0" }}>Finanças</span>
            </button>
          </div>

          {/* Navegação de mês — só aparece se month e callbacks forem passados */}
          {month && onPrevMonth && onNextMonth && (
            <div className="flex items-center gap-2">
              <button onClick={onPrevMonth} className="brut-btn-secondary !px-3 !py-2" aria-label="Mês anterior">
                {"<"}
              </button>
              <div className="min-w-[180px] border-2 border-border-brut bg-bg-card px-4 py-2 text-center font-mono text-sm uppercase">
                {formatMonth(month)}
              </div>
              <button onClick={onNextMonth} className="brut-btn-secondary !px-3 !py-2" aria-label="Próximo mês">
                {">"}
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">

            <button onClick={setting} className="brut-btn-secondary text-xs">
              Configuração
            </button>

            <button onClick={logout} className="brut-btn-destructive text-xs">
              Sair
            </button>
          </div>

        </div>
      </header>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setSidebarOpen(false)}
            aria-hidden
          />
          <Sidebar onClose={() => setSidebarOpen(false)} />
        </div>
      )}
    </>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-6 md:py-8">{children}</div>;
}
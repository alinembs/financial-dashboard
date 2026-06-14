import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { clearToken } from "@/lib/api";
import { formatMonth } from "@/lib/format";
import { Sidebar } from "@/components/Sidebar";

interface HeaderProps {
  month: Date;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onNewTransaction: () => void;
}

export function Header({ month, onPrevMonth, onNextMonth, onNewTransaction }: HeaderProps) {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  function logout() {
    clearToken();
    navigate({ to: "/login" });
  }

  return (
    <>
      <header className="sticky top-0 z-40 border-b-2 border-border-brut bg-bg-base">
        <div className="mx-auto max-w-7xl px-4 py-3 md:px-6">

          {/* ── Linha 1: Logo + ações (sempre em linha) ── */}
          <div className="flex items-center justify-between gap-2">
            <Link
              to="/dashboard"
              className="font-display text-lg font-bold uppercase tracking-tight shrink-0"
            >
              <span style={{ color: "#F5D800" }}>Lupa</span>
              <span style={{ color: "#F0F0F0" }}>Finanças</span>
            </Link>

            {/* Botões de ação — ícones no mobile, texto no desktop */}
            <div className="flex items-center gap-1.5">
              {/* Seletor de mês compacto no mobile */}
              <div className="flex items-center gap-1 md:gap-2">
                <button
                  onClick={onPrevMonth}
                  className="brut-btn-secondary !px-2 !py-1.5 text-sm"
                  aria-label="Mês anterior"
                >
                  {"<"}
                </button>
                <div className="border-2 border-border-brut bg-bg-card px-2 py-1.5 text-center font-mono text-xs uppercase whitespace-nowrap md:px-4 md:text-sm">
                  {/* Mobile: formato curto "Jun/26" | Desktop: formato longo */}
                  <span className="md:hidden">
                    {month.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(". ", "/")}
                  </span>
                  <span className="hidden md:inline">{formatMonth(month)}</span>
                </div>
                <button
                  onClick={onNextMonth}
                  className="brut-btn-secondary !px-2 !py-1.5 text-sm"
                  aria-label="Próximo mês"
                >
                  {">"}
                </button>
              </div>

              <button
                onClick={onNewTransaction}
                className="brut-btn-primary !px-2 !py-1.5 text-xs md:text-sm md:!px-4"
                aria-label="Nova transação"
              >
                {/* Mobile: só ícone | Desktop: texto completo */}
                <span className="md:hidden">+</span>
                <span className="hidden md:inline">+ Nova Transação</span>
              </button>

              <button
                className="brut-btn-secondary !px-2 !py-1.5 text-xs"
                onClick={() => setMenuOpen(true)}
                aria-label="Abrir menu"
              >
                ☰
              </button>

              <button
                onClick={logout}
                className="brut-btn-destructive !px-2 !py-1.5 text-xs hidden md:block"
                aria-label="Sair"
              >
                Sair
              </button>
            </div>
          </div>
        </div>
      </header>

      {menuOpen && (
        <div className="fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setMenuOpen(false)}
            aria-hidden
          />
          <Sidebar />
        </div>
      )}
    </>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-6 md:py-8">
      {children}
    </div>
  );
}
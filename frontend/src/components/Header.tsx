import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { formatMonth } from "@/lib/format";
import { useAppTheme } from "@/lib/theme";
import { IconMoon, IconSun } from "@/components/ui/Icons";

interface HeaderProps {
  month?: Date;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
}

export function Header({ month, onPrevMonth, onNextMonth }: HeaderProps) {
  const [theme, , toggleTheme] = useAppTheme();

  return (
    <header className="sticky top-0 z-40 border-b-2 border-border-brut bg-bg-card">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 md:px-6 md:py-3.5">
        {/* Marca */}
        <Link
          to="/dashboard"
          className="font-display text-sm md:text-base font-bold uppercase tracking-tight shrink-0 flex items-center gap-1"
        >
          <span className="bg-accent-yellow text-accent-yellow-fg px-1.5 py-0.5">Lupa</span>
          <span className="text-text-primary">Finanças</span>
        </Link>

        {/* Navegação de mês compacta */}
        {month && onPrevMonth && onNextMonth && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onPrevMonth}
              className="flex h-8 w-8 items-center justify-center border-2 border-border-brut bg-bg-base font-display text-sm font-bold text-text-primary active:translate-x-[1px] active:translate-y-[1px]"
              aria-label="Mês anterior"
            >
              &lt;
            </button>
            <div className="min-w-[104px] sm:min-w-[140px] px-1.5 text-center font-mono text-xs font-semibold uppercase tracking-wide tabular-nums">
              {formatMonth(month)}
            </div>
            <button
              type="button"
              onClick={onNextMonth}
              className="flex h-8 w-8 items-center justify-center border-2 border-border-brut bg-bg-base font-display text-sm font-bold text-text-primary active:translate-x-[1px] active:translate-y-[1px]"
              aria-label="Próximo mês"
            >
              &gt;
            </button>
          </div>
        )}

        {/* Alternância rápida de tema (Escuro / Claro Papel) */}
        <button
          type="button"
          onClick={toggleTheme}
          className="flex h-9 w-9 shrink-0 items-center justify-center border-2 border-border-brut bg-bg-base text-text-primary active:translate-x-[1px] active:translate-y-[1px]"
          aria-label={theme === "dark" ? "Mudar para tema claro" : "Mudar para tema escuro"}
          title={theme === "dark" ? "Tema claro (papel)" : "Tema escuro"}
        >
          {theme === "dark" ? <IconSun size={16} /> : <IconMoon size={16} />}
        </button>
      </div>
    </header>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl space-y-5 px-3.5 py-4 md:px-6 md:py-7">
      {children}
    </div>
  );
}

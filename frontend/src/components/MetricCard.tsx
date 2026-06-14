import type { ReactNode } from "react";
import { formatBRL } from "@/lib/format";

interface MetricCardProps {
  label: string;
  value: number;
  accent?: "default" | "yellow" | "red";
  sub?: ReactNode;
}

export function MetricCard({ label, value, accent = "default", sub }: MetricCardProps) {
  const valueColor =
    accent === "yellow"
      ? "text-accent-yellow"
      : accent === "red"
      ? "text-accent-red"
      : "text-text-primary";

  return (
    <div className="brut-card brut-card-hover p-4 md:p-5 min-w-0">
      {/* Label: nunca quebra, trunca com reticências */}
      <div className="font-display text-xs font-bold uppercase tracking-wider text-text-muted truncate">
        {label}
      </div>

      {/* Valor: text-xl no mobile (cabe em 2 colunas), text-3xl no desktop */}
      <div
        className={`money mt-2 md:mt-3 text-xl sm:text-2xl md:text-3xl font-semibold tabular-nums leading-tight break-all ${valueColor}`}
      >
        {formatBRL(value)}
      </div>

      {sub && (
        <div className="mt-1.5 font-mono text-xs text-text-muted truncate">{sub}</div>
      )}
    </div>
  );
}
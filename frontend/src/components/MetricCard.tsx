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
    accent === "red" ? "text-accent-red" : "text-text-primary";

  return (
    <div className="brut-card brut-card-hover p-3.5 md:p-4 min-w-0">
      <div className="font-display text-[11px] font-bold uppercase tracking-wider text-text-muted truncate">
        {label}
      </div>

      <div
        className={`money mt-1.5 text-lg sm:text-xl md:text-2xl font-bold leading-tight break-all ${valueColor}`}
      >
        {formatBRL(value)}
      </div>

      {sub && (
        <div className="mt-1 text-xs text-text-muted truncate">{sub}</div>
      )}
    </div>
  );
}

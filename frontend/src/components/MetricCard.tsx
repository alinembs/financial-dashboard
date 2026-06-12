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
    accent === "yellow" ? "text-accent-yellow" : accent === "red" ? "text-accent-red" : "text-text-primary";
  return (
    <div className="brut-card brut-card-hover p-5">
      <div className="font-display text-xs font-bold uppercase tracking-wider text-text-muted">{label}</div>
      <div className={`money mt-3 text-3xl font-semibold tabular-nums ${valueColor}`}>{formatBRL(value)}</div>
      {sub && <div className="mt-2 font-mono text-xs text-text-muted">{sub}</div>}
    </div>
  );
}

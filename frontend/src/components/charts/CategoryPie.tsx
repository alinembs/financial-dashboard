import { formatBRL } from "@/lib/format";

interface Datum {
  name: string;
  value: number;
  color?: string;
}

/**
 * Barras horizontais ordenadas (estilo Neobrutalism: 1 cor de destaque,
 * sem rosca/arco-íris, valores e percentuais alinhados em tabular-nums).
 */
export function CategoryPie({ data }: { data: Datum[] }) {
  if (!data.length) {
    return (
      <div className="py-6 text-center text-sm text-text-muted">
        Nenhum gasto categorizado neste mês.
      </div>
    );
  }

  const total = data.reduce((sum, d) => sum + Math.max(0, Number(d.value) || 0), 0);
  const sorted = [...data].sort((a, b) => b.value - a.value);

  return (
    <ul className="space-y-3.5">
      {sorted.map((d) => {
        const pct = total > 0 ? Math.round((d.value / total) * 100) : 0;
        const width = total > 0 ? Math.max(2, Math.min(100, (d.value / total) * 100)) : 0;
        return (
          <li key={d.name}>
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold text-text-primary truncate">{d.name}</span>
              <span className="money shrink-0 text-xs text-text-primary">
                {formatBRL(d.value)}{" "}
                <span className="text-text-muted">· {pct}%</span>
              </span>
            </div>
            <div className="h-2.5 w-full border-[1.5px] border-border-brut bg-bg-track">
              <div
                className="h-full bg-accent-yellow transition-[width] duration-150"
                style={{ width: `${width}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

import { fmtBRL } from "@/lib/format";

interface NetWorthCardProps {
  value: number;
  totalSaved: number;
  totalPhysicalDebt: number;
  totalLegalDebt: number;
}

export function NetWorthCard({ value, totalSaved, totalPhysicalDebt, totalLegalDebt }: NetWorthCardProps) {
  const positive = value >= 0;
  return (
    <div
      className="brut-card p-5 col-span-2"
      style={{ boxShadow: `4px 4px 0 ${positive ? "#F5D800" : "#FF3B3B"}` }}
    >
      <p className="font-display font-bold uppercase text-xs tracking-wider text-text-muted mb-1">
        Patrimônio Líquido
      </p>
      <p
        className={`font-mono text-3xl font-semibold tabular-nums ${
          positive ? "text-accent-yellow" : "text-accent-red"
        }`}
      >
        {positive ? "+" : ""}
        {fmtBRL(value)}
      </p>
      <div className="mt-3 grid grid-cols-3 gap-3 border-t-2 border-border-brut pt-3">
        <div>
          <p className="font-display uppercase text-[10px] tracking-wider text-text-muted">Poupado</p>
          <p className="font-mono text-sm text-[#10B981]">{fmtBRL(totalSaved)}</p>
        </div>
        <div>
          <p className="font-display uppercase text-[10px] tracking-wider text-text-muted">Dív. Pessoas</p>
          <p className="font-mono text-sm text-accent-red">{fmtBRL(totalPhysicalDebt)}</p>
        </div>
        <div>
          <p className="font-display uppercase text-[10px] tracking-wider text-text-muted">Dív. Inst.</p>
          <p className="font-mono text-sm text-accent-red">{fmtBRL(totalLegalDebt)}</p>
        </div>
      </div>
    </div>
  );
}
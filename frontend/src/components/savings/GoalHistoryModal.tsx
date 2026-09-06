import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { fmtBRL, fmtDate } from "@/lib/format";
import { ProgressBar } from "@/components/ui/ProgressBar";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import type { SavingsGoal, SavingsTransaction } from "@/types";

interface GoalHistoryModalProps {
  goal: SavingsGoal;
  onClose: () => void;
}

export function GoalHistoryModal({ goal, onClose }: GoalHistoryModalProps) {
  const txQ = useQuery({
    queryKey: ["savings-transactions", goal.id],
    queryFn: async () =>
      (
        await api.get<{ data: SavingsTransaction[]; meta: { total: number } }>(
          `/savings/${goal.id}/transactions`,
          { params: { limit: 50 } },
        )
      ).data,
  });

  const transactions = txQ.data?.data ?? [];

  // Build cumulative chart data
  const chartData = (() => {
    let running = 0;
    return [...transactions].reverse().map((t) => {
      running += t.type === "deposit" ? Number(t.amount) : -Number(t.amount);
      return {
        date: t.date.slice(5), // MM-DD
        saldo: running,
      };
    });
  })();

  const progress = goal.progress_pct ?? (goal.current_amount / goal.target_amount) * 100;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 py-8"
      onClick={onClose}
    >
      <div
        className="brut-card w-full max-w-lg p-6 space-y-5 max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-display font-bold uppercase text-lg">
              {goal.icon || "🐷"} {goal.name}
            </h2>
            <p className="font-mono text-sm text-text-muted mt-0.5">
              {fmtBRL(goal.current_amount)} / {fmtBRL(goal.target_amount)}
            </p>
          </div>
          <button
            onClick={onClose}
            className="font-mono text-text-muted hover:text-text-primary text-lg"
          >
            ✕
          </button>
        </div>

        <ProgressBar value={progress} />

        {/* Evolution Chart */}
        {chartData.length > 1 && (
          <div>
            <p className="font-display font-bold uppercase text-xs text-text-muted mb-3">
              Evolução do Saldo
            </p>
            <ResponsiveContainer width="100%" height={140}>
              <LineChart data={chartData}>
                <XAxis
                  dataKey="date"
                  tick={{ fontFamily: "IBM Plex Mono", fontSize: 10, fill: "#777" }}
                  axisLine={{ stroke: "#F0F0F0", strokeWidth: 1 }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => `R$${(v / 1000).toFixed(0)}k`}
                  tick={{ fontFamily: "IBM Plex Mono", fontSize: 10, fill: "#777" }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <Tooltip
                  formatter={(v: number) => fmtBRL(v)}
                  contentStyle={{
                    background: "#1A1A1A",
                    border: "2px solid #F0F0F0",
                    fontFamily: "IBM Plex Mono",
                    fontSize: 12,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="saldo"
                  stroke="#F5D800"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Transaction list */}
        <div>
          <p className="font-display font-bold uppercase text-xs text-text-muted mb-3">
            Movimentações
          </p>
          {txQ.isLoading ? (
            <p className="font-mono text-sm text-text-muted">Carregando...</p>
          ) : transactions.length === 0 ? (
            <p className="font-mono text-sm text-text-muted">Nenhuma movimentação ainda.</p>
          ) : (
            <div className="space-y-2">
              {transactions.map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between border-b border-border-brut pb-2"
                >
                  <div>
                    <span
                      className={`font-display font-bold uppercase text-[10px] px-1.5 py-0.5 border mr-2 ${
                        tx.type === "deposit"
                          ? "border-[#10B981] text-[#10B981]"
                          : "border-accent-red text-accent-red"
                      }`}
                    >
                      {tx.type === "deposit" ? "Depósito" : "Resgate"}
                    </span>
                    <span className="font-mono text-xs text-text-muted">{fmtDate(tx.date)}</span>
                    {tx.type === "withdrawal" && tx.to_usable && (
                      <span className="font-display font-bold uppercase text-[10px] px-1.5 py-0.5 border border-[#F5D800] text-text-primary ml-2">
                        usável
                      </span>
                    )}
                    {tx.note && (
                      <p className="font-mono text-xs text-text-muted mt-0.5">{tx.note}</p>
                    )}
                  </div>
                  <span
                    className={`font-mono text-sm font-semibold tabular-nums ${
                      tx.type === "deposit" ? "text-[#10B981]" : "text-accent-red"
                    }`}
                  >
                    {tx.type === "deposit" ? "+" : "-"}
                    {fmtBRL(Number(tx.amount))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
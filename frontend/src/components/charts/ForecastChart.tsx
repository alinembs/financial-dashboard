import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import type { CashFlowMonth } from "@/types";
import { fmtBRL } from "@/lib/format";

interface ForecastChartProps {
  data: CashFlowMonth[];
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-bg-card border-2 border-border-brut p-3 font-mono text-xs space-y-1">
      <p className="font-display font-bold uppercase">{label}</p>
      {payload.map((entry: any) => (
        <p key={entry.name} style={{ color: entry.color }}>
          {entry.name}: {fmtBRL(entry.value)}
        </p>
      ))}
    </div>
  );
};

export function ForecastChart({ data }: ForecastChartProps) {
  const formatted = data.map((d) => ({
    ...d,
    month: d.month.replace(/(\d{4})-(\d{2})/, (_, y, m) => `${m}/${y}`),
  }));

  return (
    <ResponsiveContainer width="100%" height={220}>
      <ComposedChart data={formatted} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
        <XAxis
          dataKey="month"
          tick={{ fontFamily: "IBM Plex Mono", fontSize: 11, fill: "#777" }}
          axisLine={{ stroke: "#F0F0F0", strokeWidth: 2 }}
          tickLine={false}
        />
        <YAxis
          tickFormatter={(v) => `R$${(v / 1000).toFixed(0)}k`}
          tick={{ fontFamily: "IBM Plex Mono", fontSize: 10, fill: "#777" }}
          axisLine={false}
          tickLine={false}
          width={50}
        />
        <Tooltip content={<CustomTooltip />} />
        <Legend
          wrapperStyle={{ fontFamily: "Space Grotesk", fontSize: 11, fontWeight: 700 }}
        />
        <Bar dataKey="expected_income" name="Receitas" fill="#10B981" maxBarSize={36} />
        <Bar dataKey="expected_expenses" name="Gastos" fill="#F5D800" maxBarSize={36} />
        <Bar dataKey="debt_payments_due" name="Parcelas Dívidas" fill="#FF3B3B" maxBarSize={36} />
        <Line
          type="monotone"
          dataKey="net_projection"
          name="Saldo Proj."
          stroke="#F0F0F0"
          strokeWidth={2}
          strokeDasharray="4 3"
          dot={{ fill: "#F0F0F0", r: 3 }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
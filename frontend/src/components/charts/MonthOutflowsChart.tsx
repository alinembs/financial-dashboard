import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { fmtBRL } from "@/lib/format";

export interface MonthOutflows {
  month: string;
  assinaturas: number;
  gastos: number;
  parcelamentos: number;
  dividas_fisicas: number;
  dividas_juridicas: number;
  aportes: number;
}

interface MonthOutflowsChartProps {
  data: MonthOutflows[];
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

export function MonthOutflowsChart({ data }: MonthOutflowsChartProps) {
  const formatted = data.map((d) => ({
    ...d,
    month: d.month.replace(/(\d{4})-(\d{2})/, (_, y, m) => `${m}/${y}`),
  }));

  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={formatted} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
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
        <Bar dataKey="assinaturas" name="Assinaturas" fill="#60A5FA" maxBarSize={28} />
        <Bar dataKey="gastos" name="Gastos avulsos" fill="#F5D800" maxBarSize={28} />
        <Bar dataKey="parcelamentos" name="Parcelamentos" fill="#A78BFA" maxBarSize={28} />
        <Bar dataKey="dividas_fisicas" name="Dívidas pessoas" fill="#FB923C" maxBarSize={28} />
        <Bar dataKey="dividas_juridicas" name="Dívidas instituição" fill="#FF3B3B" maxBarSize={28} />
        <Bar dataKey="aportes" name="Aportes" fill="#10B981" maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}

import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { formatBRL } from "@/lib/format";

interface Datum {
  month: string;
  total: number;
}

export function MonthlyBar({ data }: { data: Datum[] }) {
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
          <CartesianGrid stroke="var(--border-brut)" strokeOpacity={0.15} vertical={false} />
          <XAxis
            dataKey="month"
            stroke="var(--text-muted)"
            tick={{ fontFamily: "IBM Plex Mono", fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: "var(--border-brut)" }}
          />
          <YAxis
            stroke="var(--text-muted)"
            tick={{ fontFamily: "IBM Plex Mono", fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: "var(--border-brut)" }}
            tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v))}
          />
          <Tooltip
            cursor={{ fill: "rgba(245,216,0,0.1)" }}
            contentStyle={{
              backgroundColor: "#1A1A1A",
              border: "2px solid #F0F0F0",
              borderRadius: 0,
              fontFamily: "IBM Plex Mono",
            }}
            formatter={(value) => formatBRL(Number(value))}
          />
          <Bar dataKey="total" fill="var(--accent-yellow)" stroke="#F0F0F0" strokeWidth={1} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

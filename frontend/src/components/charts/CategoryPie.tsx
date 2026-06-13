import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";
import { formatBRL } from "@/lib/format";

interface Datum {
  name: string;
  value: number;
  color: string;
}

export function CategoryPie({ data }: { data: Datum[] }) {
  if (!data.length) {
    return <div className="p-8 text-center font-mono text-sm text-text-muted">// sem dados de categoria</div>;
  }
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div style={{ width: '100%', height: 300 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius={50}
              outerRadius={90}
              stroke="#F0F0F0"
              strokeWidth={2}
            >
              {data.map((d, i) => (
                <Cell key={i} fill={d.color} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                backgroundColor: "#1A1A1A",
                border: "2px solid #F0F0F0",
                borderRadius: 0,
                fontFamily: "IBM Plex Mono",
              }}
              formatter={(value) => formatBRL(Number(value))}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="space-y-2">
        {data.map((d) => (
          <li key={d.name} className="flex items-center justify-between border-b border-border-brut/30 pb-2">
            <span className="flex items-center gap-2">
              <span className="inline-block h-3 w-3 border border-border-brut" style={{ backgroundColor: d.color }} />
              <span className="font-mono text-sm">{d.name}</span>
            </span>
            <span className="money text-sm">{formatBRL(d.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

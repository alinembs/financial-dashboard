import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ymKey, fmtBRL, fmtDate, toNum } from "@/lib/format";
import { PageShell } from "@/components/Header";
import { MetricCard } from "@/components/MetricCard";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  ReferenceLine,
} from "recharts";
import type { Income, IncomeSummary, IncomeCategory, RecurrenceFrequency } from "@/types";
import { Sidebar } from "@/components/Sidebar";

export const Route = createFileRoute("/_authenticated/income")({
  ssr: false,
  component: IncomePage,
});

const INCOME_TYPES = [
  { value: "salary", label: "Salário" },
  { value: "freelance", label: "Freelance" },
  { value: "investment", label: "Investimento" },
  { value: "rental", label: "Aluguel" },
  { value: "pension", label: "Pensão" },
  { value: "gift", label: "Presente" },
  { value: "other", label: "Outro" },
];

const PIE_COLORS = ["#F5D800", "#FF3B3B", "#10B981", "#3B82F6", "#A855F7", "#F97316", "#EC4899"];

function NewIncomeModal({
  categories,
  onClose,
}: {
  categories: IncomeCategory[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    type: "salary",
    description: "",
    source: "",
    amount: "",
    received_date: new Date().toISOString().slice(0, 10),
    category_id: "",
    is_received: true,
    is_recurring: false,
    recurrence_frequency: "monthly" as RecurrenceFrequency,
    expected_date: "",
    notes: "",
  });

  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }));
  const futureCount =
    form.is_recurring && form.recurrence_frequency === "monthly"
      ? 12
      : form.is_recurring && form.recurrence_frequency === "yearly"
        ? 3
        : form.is_recurring
          ? 24
          : 0;

  const mut = useMutation({
    mutationFn: () =>
      api.post("/incomes", {
        type: form.type,
        description: form.description,
        source: form.source || undefined,
        amount: parseFloat(form.amount),
        received_date: form.is_received ? form.received_date : undefined,
        category_id: form.category_id || undefined,
        is_received: form.is_received,
        is_recurring: form.is_recurring,
        recurrence_frequency: form.is_recurring ? form.recurrence_frequency : undefined,
        expected_date: !form.is_received ? form.expected_date || undefined : undefined,
        notes: form.notes || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["incomes"] });
      qc.invalidateQueries({ queryKey: ["income-summary"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      onClose();
    },
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 py-8"
      onClick={onClose}
    >
      <div
        className="brut-card w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center">
          <h2 className="font-display font-bold uppercase">Nova Receita</h2>
          <button onClick={onClose} className="font-mono text-text-muted">✕</button>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">Tipo *</label>
              <select value={form.type} onChange={(e) => set("type", e.target.value)} className="brut-input">
                {INCOME_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">Categoria</label>
              <select value={form.category_id} onChange={(e) => set("category_id", e.target.value)} className="brut-input">
                <option value="">Sem categoria</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">Descrição *</label>
            <input type="text" value={form.description} onChange={(e) => set("description", e.target.value)} className="brut-input" placeholder="Ex: Salário Junho" />
          </div>
          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">Fonte/Pagador</label>
            <input type="text" value={form.source} onChange={(e) => set("source", e.target.value)} className="brut-input" placeholder="Ex: Empresa XYZ" />
          </div>
          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">Valor (R$) *</label>
            <input type="number" min="0.01" step="0.01" value={form.amount} onChange={(e) => set("amount", e.target.value)} className="brut-input" placeholder="0,00" />
          </div>

          {/* Já recebi toggle */}
          <div className="flex items-center justify-between border-2 border-border-brut p-3">
            <p className="font-display font-bold uppercase text-xs">Já recebi?</p>
            <div className="flex border-2 border-border-brut overflow-hidden cursor-pointer" onClick={() => set("is_received", !form.is_received)}>
              <div className={`px-3 py-1.5 font-display font-bold uppercase text-xs ${!form.is_received ? "bg-accent-yellow text-bg-base" : "bg-bg-card text-text-muted"}`}>Não</div>
              <div className={`px-3 py-1.5 font-display font-bold uppercase text-xs border-l-2 border-border-brut ${form.is_received ? "bg-accent-yellow text-bg-base" : "bg-bg-card text-text-muted"}`}>Sim</div>
            </div>
          </div>

          {form.is_received ? (
            <div>
              <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">Data de recebimento</label>
              <input type="date" value={form.received_date} onChange={(e) => set("received_date", e.target.value)} className="brut-input" />
            </div>
          ) : (
            <div>
              <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">Data esperada</label>
              <input type="date" value={form.expected_date} onChange={(e) => set("expected_date", e.target.value)} className="brut-input" />
            </div>
          )}

          {/* Recorrente toggle */}
          <div className="border-2 border-border-brut p-3 space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-display font-bold uppercase text-xs">Recorrente?</p>
              <div className="flex border-2 border-border-brut overflow-hidden cursor-pointer" onClick={() => set("is_recurring", !form.is_recurring)}>
                <div className={`px-3 py-1.5 font-display font-bold uppercase text-xs ${!form.is_recurring ? "bg-accent-yellow text-bg-base" : "bg-bg-card text-text-muted"}`}>Não</div>
                <div className={`px-3 py-1.5 font-display font-bold uppercase text-xs border-l-2 border-border-brut ${form.is_recurring ? "bg-accent-yellow text-bg-base" : "bg-bg-card text-text-muted"}`}>Sim</div>
              </div>
            </div>
            {form.is_recurring && (
              <>
                <div>
                  <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">Frequência</label>
                  <select value={form.recurrence_frequency} onChange={(e) => set("recurrence_frequency", e.target.value)} className="brut-input">
                    <option value="weekly">Semanal</option>
                    <option value="quarterly">Trimestral</option>
                    <option value="monthly">Mensal</option>
                    <option value="yearly">Anual</option>
                  </select>
                </div>
                <p className="font-mono text-xs text-[#10B981]">
                  Serão criados +{futureCount} lançamentos futuros automaticamente
                </p>
              </>
            )}
          </div>
        </div>

        <div className="flex gap-3">
          <button className="brut-btn-secondary flex-1" onClick={onClose}>Cancelar</button>
          <button
            className="brut-btn-primary flex-1"
            disabled={!form.description || !form.amount || mut.isPending}
            onClick={() => mut.mutate()}
          >
            {mut.isPending ? "..." : "Salvar"}
          </button>
        </div>
        {mut.isError && <p className="font-mono text-xs text-accent-red">Erro ao salvar receita.</p>}
      </div>
    </div>
  );
}

function IncomeItem({ income, onMarkReceived }: { income: Income; onMarkReceived: (id: string) => void }) {
  const isPending = !income.is_received;
  return (
    <div className={`flex items-center justify-between py-3 border-b border-border-brut ${isPending ? "opacity-70" : ""}`}>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-display font-bold text-sm">{income.description}</span>
          {isPending && (
            <span className="font-display font-bold uppercase text-[10px] border border-text-muted text-text-muted px-1.5 py-0.5">
              Previsto
            </span>
          )}
          {income.is_recurring && (
            <span className="font-display font-bold uppercase text-[10px] border border-accent-yellow text-accent-yellow px-1.5 py-0.5">
              Recorrente
            </span>
          )}
        </div>
        <p className="font-mono text-xs text-text-muted mt-0.5">
          {income.source && `${income.source} · `}
          {income.type} · {fmtDate(income.received_date ?? income.expected_date ?? "")}
        </p>
      </div>
      <div className="flex items-center gap-3 ml-4 shrink-0">
        <span className="font-mono text-sm font-semibold tabular-nums text-[#10B981]">
          +{fmtBRL(income.amount)}
        </span>
        {isPending && (
          <button
            className="font-display font-bold uppercase text-[10px] border border-[#10B981] text-[#10B981] px-2 py-1 hover:bg-[#10B981] hover:text-bg-base transition-colors"
            onClick={() => onMarkReceived(income.id)}
          >
            Confirmar
          </button>
        )}
      </div>
    </div>
  );
}

function IncomePage() {
  const [menuOpen, setMenuOpen] = useState(false);

  const [month, setMonth] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d;
  });
  const [newOpen, setNewOpen] = useState(false);
  const ym = ymKey(month);
  const qc = useQueryClient();

  const incomesQ = useQuery({
    queryKey: ["incomes", ym],
    queryFn: async () =>
      (await api.get<Income[]>("/incomes", { params: { month: ym } })).data,
  });
  const summaryQ = useQuery({
    queryKey: ["income-summary", ym],
    queryFn: async () =>
      (await api.get<IncomeSummary>("/incomes/summary", { params: { month: ym } })).data,
  });
  const categoriesQ = useQuery({
    queryKey: ["income-categories"],
    queryFn: async () => (await api.get<IncomeCategory[]>("/incomes/categories")).data,
  });
  const forecastQ = useQuery({
    queryKey: ["income-forecast"],
    queryFn: async () => (await api.get<Income[]>("/incomes/forecast")).data,
    staleTime: 60_000,
  });

  const markReceivedMut = useMutation({
    mutationFn: (id: string) =>
      api.patch(`/incomes/${id}/mark-received`, {
        received_date: new Date().toISOString().slice(0, 10),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["incomes", ym] });
      qc.invalidateQueries({ queryKey: ["income-summary", ym] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
    },
  });

  const incomes = Array.isArray(incomesQ.data) ? incomesQ.data : (incomesQ.data as any)?.data ?? [];
  const summary = summaryQ.data;
  const categories = categoriesQ.data ?? [];

  // Chart data for 12-month bar
  const barData = (summary?.monthly_trend ?? []).map((m) => ({
    month: m.month.slice(5),
    total: m.total,
    isFuture: m.month > ym,
  }));

  // Average for reference line
  const avgTotal = barData.length
    ? barData.reduce((s, d) => s + d.total, 0) / barData.length
    : 0;

  const yoyGrowth = summary?.yoy_growth ?? 0;

  function prevMonth() {
    setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1));
  }
  function nextMonth() {
    setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1));
  }

  return (
    <>
      {/* HEADER CORRIGIDO — usa as variáveis reais da página */}
      <div className="sticky top-0 z-40 border-b-2 border-border-brut bg-bg-base px-4 py-3 md:px-6">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display font-bold text-base md:text-xl uppercase tracking-tight shrink-0">
            💰 Receitas
          </h1>

          <div className="flex items-center gap-1.5">
            <button
              onClick={prevMonth}
              className="brut-btn-secondary !px-2 !py-1.5 text-sm"
              aria-label="Mês anterior"
            >
              {"<"}
            </button>

            <div className="border-2 border-border-brut bg-bg-card px-2 py-1.5 text-center font-mono text-xs uppercase whitespace-nowrap">
              {/* Mobile: "jun/26" | Desktop: formato longo via ymKey */}
              <span className="md:hidden">
                {month.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(". ", "/")}
              </span>
              <span className="hidden md:inline">{ym}</span>
            </div>

            <button
              onClick={nextMonth}
              className="brut-btn-secondary !px-2 !py-1.5 text-sm"
              aria-label="Próximo mês"
            >
              {">"}
            </button>
            <button
              className="brut-btn-secondary text-xs"
              onClick={() => setMenuOpen(true)}
              aria-label="Abrir menu"
            >
              ☰
            </button>
            <button
              onClick={() => setNewOpen(true)}
              className="brut-btn-primary !px-2 !py-1.5 text-xs md:text-sm md:!px-4"
            >
              <span className="md:hidden">+</span>
              <span className="hidden md:inline">+ Nova Receita</span>
            </button>
          </div>
        </div>
      </div>
      <PageShell>
        {/* Summary Cards */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <MetricCard
            label="Total Recebido"
            value={summary?.total_received ?? 0}
            accent="yellow"
          />
          <MetricCard
            label="Previsto (não recebido)"
            value={summary?.total_expected ?? 0}
          />
          <div className="brut-card p-4 flex flex-col justify-center">
            <p className="font-display font-bold uppercase text-xs text-text-muted">
              vs. mês anterior
            </p>
            <p
              className={`font-mono text-2xl font-semibold tabular-nums mt-1 ${yoyGrowth >= 0 ? "text-accent-yellow" : "text-accent-red"
                }`}
            >
              {yoyGrowth >= 0 ? "+" : ""}
              {yoyGrowth.toFixed(1)}%
            </p>
          </div>
        </div>

        {/* Bar Chart - 12 months */}
        <section className="brut-card p-5">
          <h2 className="font-display font-bold uppercase text-xs text-text-muted mb-4">
            Receita Mensal — Últimos 12 Meses
          </h2>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={barData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
              <XAxis dataKey="month" tick={{ fontFamily: "IBM Plex Mono", fontSize: 10, fill: "#777" }} axisLine={{ stroke: "#F0F0F0", strokeWidth: 1 }} tickLine={false} />
              <YAxis tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} tick={{ fontFamily: "IBM Plex Mono", fontSize: 10, fill: "#777" }} axisLine={false} tickLine={false} width={36} />
              <Tooltip
                formatter={(v: number) => fmtBRL(v)}
                contentStyle={{ background: "#1A1A1A", border: "2px solid #F0F0F0", fontFamily: "IBM Plex Mono", fontSize: 12 }}
              />
              <ReferenceLine y={avgTotal} stroke="#777" strokeDasharray="4 3" />
              <Bar dataKey="total" maxBarSize={32}>
                {barData.map((entry, i) => (
                  <Cell key={i} fill={entry.isFuture ? "#555" : "#F5D800"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </section>

        {/* Pie chart by type */}
        {summary?.by_type && summary.by_type.length > 0 && (
          <section className="brut-card p-5">
            <h2 className="font-display font-bold uppercase text-xs text-text-muted mb-4">
              Receita por Tipo
            </h2>
            <div className="flex items-center gap-6 flex-wrap">
              <ResponsiveContainer width={180} height={180}>
                <PieChart>
                  <Pie data={summary.by_type} dataKey="total" nameKey="type" cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={3}>
                    {summary.by_type.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => fmtBRL(v)} contentStyle={{ background: "#1A1A1A", border: "2px solid #F0F0F0", fontFamily: "IBM Plex Mono", fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-2">
                {summary.by_type.map((item, i) => (
                  <div key={item.type} className="flex items-center gap-2">
                    <span className="w-3 h-3 shrink-0" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                    <span className="font-mono text-xs text-text-muted capitalize">{item.type}</span>
                    <span className="font-mono text-xs ml-auto">{toNum(item.percentage).toFixed(0)}%</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Income list */}
        <section className="brut-card p-5">
          <h2 className="font-display font-bold uppercase text-xs text-text-muted mb-4">
            Receitas de {ym}
          </h2>
          {incomes.length === 0 ? (
            <p className="font-mono text-sm text-text-muted">Nenhuma receita neste mês.</p>
          ) : (
            <div>
              {(incomes ?? []).map((inc) => (
                <IncomeItem
                  key={inc.id}
                  income={inc}
                  onMarkReceived={(id) => markReceivedMut.mutate(id)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Forecast */}
        {(forecastQ.data ?? []).length > 0 && (
          <section className="brut-card p-5">
            <h2 className="font-display font-bold uppercase text-xs text-text-muted mb-4">
              📅 Previsão de Recebimentos
            </h2>
            <div className="space-y-2">
              {(forecastQ.data ?? []).map((inc) => (
                <div
                  key={inc.id}
                  className="flex items-center justify-between py-2 border-b border-border-brut"
                >
                  <div>
                    <p className="font-display font-bold text-sm">{inc.description}</p>
                    <p className="font-mono text-xs text-text-muted">
                      {inc.source && `${inc.source} · `}
                      {fmtDate(inc.expected_date ?? "")}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-semibold tabular-nums text-[#10B981]">
                      +{fmtBRL(inc.amount)}
                    </span>
                    <button
                      className="font-display font-bold uppercase text-[10px] border border-[#10B981] text-[#10B981] px-2 py-1 hover:bg-[#10B981] hover:text-bg-base transition-colors"
                      onClick={() => markReceivedMut.mutate(inc.id)}
                    >
                      Marcar recebido
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </PageShell>

      {newOpen && (
        <NewIncomeModal categories={categories} onClose={() => setNewOpen(false)} />
      )}
      {
        menuOpen && (
          <div className="fixed inset-0 z-50">
            <div
              className="absolute inset-0 bg-black/60"
              onClick={() => setMenuOpen(false)}
              aria-hidden
            />
            <Sidebar />
          </div>
        )
      }
    </>
  );
}
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ymKey, fmtBRL } from "@/lib/format";
import { Header, PageShell } from "@/components/Header";
import { MetricCard } from "@/components/MetricCard";
import { CategoryPie } from "@/components/charts/CategoryPie";
import { MonthlyBar } from "@/components/charts/MonthlyBar";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { NewTransactionModal } from "@/components/NewTransactionModal";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { NetWorthCard } from "@/components/ui/NetWorthCard";
import {
  InstallmentsList,
  SubscriptionsList,
  TransactionsList,
} from "@/components/lists";
import type {
  Category,
  DashboardOverview,
  InstallmentGroup,
  PaymentMethod,
  Transaction,
} from "@/types";

export const Route = createFileRoute("/_authenticated/dashboard")({
  ssr: false,
  component: Dashboard,
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="brut-card p-5">
      <h2 className="font-display text-sm font-bold uppercase tracking-wider text-text-muted">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Dashboard() {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d;
  });
  const [modalOpen, setModalOpen] = useState(false);
  const ym = ymKey(month);

  const transactionsQ = useQuery({
    queryKey: ["transactions", ym],
    queryFn: async () =>
      (await api.get<Transaction[]>("/transactions", { params: { month: ym } })).data,
  });
  const categoriesQ = useQuery({
    queryKey: ["categories"],
    queryFn: async () => (await api.get<Category[]>("/categories")).data,
  });
  const paymentsQ = useQuery({
    queryKey: ["payment-methods"],
    queryFn: async () => (await api.get<PaymentMethod[]>("/payment-methods")).data,
  });
  const installmentsQ = useQuery({
    queryKey: ["installments", ym],
    queryFn: async () =>
      (await api.get<InstallmentGroup[]>("/installments", { params: { month: ym } })).data,
  });
  const monthlyVariationQ = useQuery({
    queryKey: ["dashboard", "monthly-variation", ym],
    queryFn: async () =>
      (
        await api.get<{ month: string; total: number }[]>("/dashboard/monthly-variation", {
          params: { months: 12, until: ym },
        })
      ).data,
  });
  const overviewQ = useQuery({
    queryKey: ["dashboard-summary", ym],
    queryFn: async () =>
      (await api.get<DashboardOverview>("/dashboard/summary", { params: { month: ym } })).data,
    staleTime: 60_000,
  });

  const transactions = transactionsQ.data ?? [];
  const categories = categoriesQ.data ?? [];
  const paymentMethods = paymentsQ.data ?? [];
  const overview = overviewQ.data;

  const totalMonth = useMemo(
    () => transactions.reduce((s, t) => s + Number(t.amount || 0), 0),
    [transactions],
  );
  const subscriptions = useMemo(
    () => transactions.filter((t) => t.type === "subscription"),
    [transactions],
  );
  const subscriptionsTotal = subscriptions.reduce((s, t) => s + Number(t.amount || 0), 0);

  const creditCards = paymentMethods.filter((p) => p.type === "credit_card");
  const creditCardTotals = creditCards.map((card) => {
    const total = transactions
      .filter((t) => t.payment_method_id === card.id)
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    return { ...card, total };
  });

  const categoryData = useMemo(() => {
    const map = new Map<string, { name: string; value: number; color: string }>();
    for (const t of transactions) {
      const cat = t.category ?? categories.find((c) => c.id === t.category_id);
      if (!cat) continue;
      const cur = map.get(cat.id) ?? { name: cat.name, value: 0, color: cat.color || "#F5D800" };
      cur.value += Number(t.amount || 0);
      map.set(cat.id, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value);
  }, [transactions, categories]);

  // Build alert items
  const alertItems = useMemo(() => {
    if (!overview?.alerts) return [];
    const a = overview.alerts;
    const items = [];
    if (a.physical_debts_due_soon > 0)
      items.push({
        id: "phys-due",
        message: `${a.physical_debts_due_soon} dívida(s) com pessoas vencendo em 7 dias`,
        actionLabel: "Ver Dívidas",
        onAction: () => (window.location.href = "/debts"),
      });
    if (a.legal_debts_due_soon > 0)
      items.push({
        id: "legal-due",
        message: `${a.legal_debts_due_soon} parcela(s) de instituição vencendo em 7 dias`,
        actionLabel: "Ver Dívidas",
        onAction: () => (window.location.href = "/debts"),
      });
    if (a.overdue_physical_debts > 0)
      items.push({
        id: "phys-overdue",
        message: `${a.overdue_physical_debts} dívida(s) com pessoas em atraso`,
        actionLabel: "Regularizar",
        onAction: () => (window.location.href = "/debts"),
      });
    if (a.goals_near_completion > 0)
      items.push({
        id: "goals-near",
        message: `${a.goals_near_completion} meta(s) quase atingida(s)! 🎉`,
        actionLabel: "Ver Porquinhos",
        onAction: () => (window.location.href = "/savings"),
      });
    return items;
  }, [overview]);

  function prevMonth() {
    setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1));
  }
  function nextMonth() {
    setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1));
  }
  function onNewTransaction() {
    setModalOpen(true);
  }
  return (
    <>
      <Header
        month={month}
        onPrevMonth={prevMonth}
        onNextMonth={nextMonth}
      />
      <PageShell>

        <div className="flex justify-center items-center gap-2">
          <h1 className="font-display text-xl font-bold uppercase">📊 Dashboard</h1>
          <button onClick={onNewTransaction} className="brut-btn-primary text-sm">
            + Nova Transação
          </button>
        </div>
        {/* Alert Banner */}
        {alertItems.length > 0 && <AlertBanner items={alertItems} />}

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <MetricCard label="Gasto total do mês" value={totalMonth} accent="yellow" />
          {creditCardTotals.map((c) => (
            <MetricCard key={c.id} label={`Fatura · ${c.name}`} value={c.total} accent="red" />
          ))}
          <MetricCard
            label="Assinaturas do mês"
            value={subscriptionsTotal}
            sub={`${subscriptions.length} ativa(s)`}
          />
          {overview && (
            <>
              <MetricCard
                label="Receitas do Mês"
                value={overview.monthly_income}
                accent="yellow"
                sub={`Previsto: ${fmtBRL(0)}`}
              />
              <MetricCard
                label="🐷 Total em Porquinhos"
                value={overview.total_saved_in_goals}
                accent="yellow"
              />
              <MetricCard
                label="Dívidas c/ Pessoas"
                value={overview.total_physical_debt}
                accent={overview.total_physical_debt > 0 ? "red" : undefined}
              />
              <MetricCard
                label="Dívidas c/ Instituições"
                value={overview.total_legal_debt}
                accent={overview.total_legal_debt > 0 ? "red" : undefined}
              />
            </>
          )}
        </div>

        {/* Net Worth Card */}
        {overview && (
          <div className="grid grid-cols-2 gap-4">
            <NetWorthCard
              value={overview.net_worth}
              totalSaved={overview.total_saved_in_goals}
              totalPhysicalDebt={overview.total_physical_debt}
              totalLegalDebt={overview.total_legal_debt}
            />
          </div>
        )}

        {/* Charts */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Section title="Gastos por categoria">
            <CategoryPie data={categoryData} />
          </Section>
          <Section title="Variação · últimos 12 meses">
            <MonthlyBar data={monthlyVariationQ.data ?? []} />
          </Section>
        </div>

        {/* Cash Flow Forecast */}
        {overview?.cash_flow_projection && overview.cash_flow_projection.length > 0 && (
          <Section title="Fluxo de Caixa Projetado — próximos 3 meses">
            <ForecastChart data={overview.cash_flow_projection} />
          </Section>
        )}

        <Section title="Parcelamentos ativos">
          <InstallmentsList items={installmentsQ.data ?? []} />
        </Section>
        <Section title="Assinaturas do mês">
          <SubscriptionsList items={subscriptions} />
        </Section>
        <Section title="Todas as transações do mês">
          <TransactionsList items={transactions} />
        </Section>
      </PageShell>
      <NewTransactionModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
}
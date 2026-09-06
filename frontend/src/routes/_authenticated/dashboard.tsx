import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ymKey, fmtBRL, formatMonth } from "@/lib/format";
import { Header, PageShell } from "@/components/Header";
import { MetricCard } from "@/components/MetricCard";
import { CategoryPie } from "@/components/charts/CategoryPie";
import { MonthlyBar } from "@/components/charts/MonthlyBar";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { MonthOutflowsChart } from "@/components/charts/MonthOutflowsChart";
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

  const navigate = useNavigate();

  // Lista detalhada do mês (tabela). Demais agregados vêm do summary.
  const transactionsQ = useQuery({
    queryKey: ["transactions", ym],
    queryFn: async () =>
      (await api.get<Transaction[]>("/transactions", { params: { month: ym } })).data,
    staleTime: 30_000,
  });
  const categoriesQ = useQuery({
    queryKey: ["categories"],
    queryFn: async () => (await api.get<Category[]>("/categories")).data,
  });
  const paymentsQ = useQuery({
    queryKey: ["payment-methods"],
    queryFn: async () => (await api.get<PaymentMethod[]>("/payment-methods")).data,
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
  const prevLabel = formatMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1));

  // Total do mês: prefere o agregado do summary; cai p/ soma local durante load.
  const transactionsTotal = useMemo(
    () => transactions.reduce((s, t) => s + Number(t.amount || 0), 0),
    [transactions],
  );
  const totalMonth = overview?.total_spent ?? transactionsTotal;

  // Assinaturas: prefere subscriptions_list/total do summary.
  const subscriptions = useMemo(
    () => overview?.subscriptions_list ?? transactions.filter((t) => t.type === "subscription"),
    [overview, transactions],
  );
  const subscriptionsTotal =
    overview?.subscriptions_total ??
    subscriptions.reduce((s, t) => s + Number(t.amount || 0), 0);
  // Faturas por cartão: prefere by_payment_method do summary.
  const creditCardTotals = useMemo(() => {
    if (overview?.by_payment_method?.length) {
      return overview.by_payment_method
        .filter((p) => p.type === "credit_card")
        .map((p) => ({
          id: p.id ?? p.payment_method ?? "",
          name: p.payment_method ?? "—",
          total: Number(p.total || 0),
        }));
    }
    return paymentMethods
      .filter((p) => p.type === "credit_card")
      .map((card) => ({
        id: card.id,
        name: card.name,
        total: transactions
          .filter((t) => t.payment_method_id === card.id)
          .reduce((s, t) => s + Number(t.amount || 0), 0),
      }));
  }, [overview, paymentMethods, transactions]);

  // Parcelamentos ativos: prefere active_installments do summary.
  const installments: InstallmentGroup[] = useMemo(() => {
    if (overview?.active_installments?.length) {
      return overview.active_installments.map((a) => {
        const total = Number(a.total_parcelas || 0);
        const remaining = Number(a.remaining || 0);
        return {
          id: a.installment_group_id,
          description: a.description,
          total_installments: total,
          current_installment: total - remaining + 1,
          installment_amount: remaining > 0 ? Number(a.remaining_amount || 0) / remaining : 0,
          next_due_date: a.next_due,
        };
      });
    }
    return [];
  }, [overview]);

  // Gastos por categoria: prefere by_category do summary.
  const categoryData = useMemo(() => {
    if (overview?.by_category?.length) {
      return overview.by_category.map((c) => ({
        name: c.category ?? "Sem categoria",
        value: Number(c.total || 0),
        color: c.color || "#F5D800",
      }));
    }
    const map = new Map<string, { name: string; value: number; color: string }>();
    for (const t of transactions) {
      const cat = t.category ?? categories.find((c) => c.id === t.category_id);
      if (!cat) continue;
      const cur = map.get(cat.id) ?? { name: cat.name, value: 0, color: cat.color || "#F5D800" };
      cur.value += Number(t.amount || 0);
      map.set(cat.id, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value);
  }, [overview, transactions, categories]);

  // Saídas do mês p/ o gráfico de barras (modelo do fluxo projetado).
  // Gastos avulsos = total do mês menos assinaturas e parcelas (p/ não duplicar).
  const outflowsData = useMemo(() => {
    if (!overview) return [];
    const subs = Number(overview.subscriptions_total ?? 0);
    const parc = Number(overview.parcelamentos_mes ?? 0);
    const avulsos = Math.max(0, Number(overview.total_spent ?? 0) - subs - parc);
    return [
      {
        month: ym,
        assinaturas: subs,
        gastos: avulsos,
        parcelamentos: parc,
        dividas_fisicas: Number(overview.dividas_fisicas_mes ?? 0),
        dividas_juridicas: Number(overview.dividas_juridicas_mes ?? 0),
        aportes: Number(overview.aportes_mes ?? 0),
      },
    ];
  }, [overview, ym]);

  // Build alert items
  const alertItems = useMemo(() => {
    if (!overview?.alerts) return [];
    const a = overview.alerts;
    const goDebts = () => navigate({ to: "/debts" });
    const goSavings = () => navigate({ to: "/savings" });
    const items = [];
    if (a.physical_debts_due_soon > 0)
      items.push({
        id: "phys-due",
        message: `${a.physical_debts_due_soon} dívida(s) com pessoas vencendo em 7 dias`,
        actionLabel: "Ver Dívidas",
        onAction: goDebts,
      });
    if (a.legal_debts_due_soon > 0)
      items.push({
        id: "legal-due",
        message: `${a.legal_debts_due_soon} parcela(s) de instituição vencendo em 7 dias`,
        actionLabel: "Ver Dívidas",
        onAction: goDebts,
      });
    if (a.overdue_physical_debts > 0)
      items.push({
        id: "phys-overdue",
        message: `${a.overdue_physical_debts} dívida(s) com pessoas em atraso`,
        actionLabel: "Regularizar",
        onAction: goDebts,
      });
    if (a.goals_near_completion > 0)
      items.push({
        id: "goals-near",
        message: `${a.goals_near_completion} meta(s) quase atingida(s)! 🎉`,
        actionLabel: "Ver Porquinhos",
        onAction: goSavings,
      });
    return items;
  }, [overview, navigate]);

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
                sub={`Saldo disponível: ${fmtBRL(overview.available_balance)}`}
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
          {overview && (
            <>
              <MetricCard
                label="Disponível"
                value={overview.disponivel ?? 0}
                accent={(overview.disponivel ?? 0) < 0 ? "red" : undefined}
                sub={(overview.disponivel ?? 0) < 0 ? "faltou" : undefined}
              />
              <MetricCard
                label="🐷 Disponível fixo"
                value={overview.disponivel_fixo ?? 0}
                accent="yellow"
              />
              <MetricCard
                label="Disponível total"
                value={overview.disponivel_total ?? 0}
                accent="yellow"
              />
              <MetricCard
                label="Receita total"
                value={overview.receita_total ?? 0}
                accent="yellow"
              />
              <MetricCard label={`Sobra de ${prevLabel}`} value={overview.sobra_anterior ?? 0} />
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
            <MonthlyBar data={overview?.monthly_trend ?? []} />
          </Section>
        </div>

        {/* Cash Flow Forecast */}
        {overview?.cash_flow_projection && overview.cash_flow_projection.length > 0 && (
          <Section title="Fluxo de Caixa Projetado — próximos 3 meses">
            <ForecastChart data={overview.cash_flow_projection} />
          </Section>
        )}

        {/* Saídas do mês */}
        {outflowsData.length > 0 && (
          <Section title="Saídas do mês">
            <MonthOutflowsChart data={outflowsData} />
          </Section>
        )}

        <Section title="Parcelamentos ativos">
          <InstallmentsList items={installments} />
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
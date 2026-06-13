import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ymKey } from "@/lib/format";
import { Header, PageShell } from "@/components/Header";
import { MetricCard } from "@/components/MetricCard";
import { CategoryPie } from "@/components/charts/CategoryPie";
import { MonthlyBar } from "@/components/charts/MonthlyBar";
import { NewTransactionModal } from "@/components/NewTransactionModal";
import {
  InstallmentsList,
  SubscriptionsList,
  TransactionsList,
} from "@/components/lists";
import type { Category, InstallmentGroup, PaymentMethod, Transaction } from "@/types";

export const Route = createFileRoute("/_authenticated/dashboard")({
  ssr: false,
  component: Dashboard,
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="brut-card p-5">
      <h2 className="font-display text-sm font-bold uppercase tracking-wider text-text-muted">{title}</h2>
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

  const transactions = transactionsQ.data ?? [];
  const categories = categoriesQ.data ?? [];
  const paymentMethods = paymentsQ.data ?? [];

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

  const monthlyVariation = monthlyVariationQ.data ?? [];
  //
  function prevMonth() {
    setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1));
  }
  function nextMonth() {
    setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1));
  }

  return (
    <>
      <Header
        month={month}
        onPrevMonth={prevMonth}
        onNextMonth={nextMonth}
        onNewTransaction={() => setModalOpen(true)}
      />
      <PageShell>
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
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Section title="Gastos por categoria">
            <CategoryPie data={categoryData} />
          </Section>
          <Section title="Variação · últimos 12 meses">
            <MonthlyBar data={monthlyVariation} />
          </Section>
        </div>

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

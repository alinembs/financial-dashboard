import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { FinancialPeaceCard } from "@/components/financialPeace/FinancialPeaceCard";
import {
  InstallmentsList,
  SubscriptionsList,
  TransactionsList,
} from "@/components/lists";
import type {
  Category,
  DashboardOverview,
  InstallmentGroup,
  InvoiceSummary,
  PaymentMethod,
  Transaction,
} from "@/types";

export const Route = createFileRoute("/_authenticated/dashboard")({
  ssr: false,
  component: Dashboard,
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="brut-card p-4 md:p-5">
      <h2 className="font-display text-xs font-bold uppercase tracking-wider text-text-muted">
        {title}
      </h2>
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

function fmtShortDate(iso: string): string {
  const [, m, d] = iso.split("-");
  return d && m ? `${d}/${m}` : iso;
}

function Dashboard() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d;
  });
  const [modalOpen, setModalOpen] = useState(false);
  const ym = ymKey(month);

  const navigate = useNavigate();

  const openInvoicesQ = useQuery({
    queryKey: ["invoices", "open"],
    queryFn: async () =>
      (await api.get<InvoiceSummary[]>("/invoices", { params: { is_paid: "false" } })).data,
    staleTime: 30_000,
  });

  const payInvoiceMut = useMutation({
    mutationFn: async (id: string) => (await api.post(`/invoices/${id}/pay`)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      qc.invalidateQueries({ queryKey: ["transactions"] });
    },
  });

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
        message: `${a.goals_near_completion} meta(s) quase atingida(s)`,
        actionLabel: "Ver Porquinhos",
        onAction: goSavings,
      });
    return items;
  }, [overview, navigate]);

  const openInvoices = openInvoicesQ.data ?? [];
  const nextOpenInvoice = useMemo(() => {
    if (!openInvoices.length) return null;
    return [...openInvoices].sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  }, [openInvoices]);
  const openInvoicesTotal = useMemo(
    () => openInvoices.reduce((sum, i) => sum + Number(i.total || 0), 0),
    [openInvoices],
  );
  const cardNameById = useMemo(
    () => new Map(paymentMethods.map((p) => [p.id, p.name])),
    [paymentMethods],
  );
  const totalDebts = (overview?.total_physical_debt ?? 0) + (overview?.total_legal_debt ?? 0);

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
        {/* Alert Banner */}
        {alertItems.length > 0 && <AlertBanner items={alertItems} />}

        {/* Hero: Saldo Disponível + CTA Principal */}
        {overviewQ.isLoading ? (
          <div className="space-y-3">
            <div className="brut-skeleton h-28 w-full" />
            <div className="brut-skeleton h-12 w-full" />
          </div>
        ) : (
          <div className="space-y-3">
            <section className="brut-hero p-4 md:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-display text-xs font-bold uppercase tracking-wider text-text-muted">
                    Saldo disponível
                  </div>
                  <div
                    className={`money mt-1 text-3xl md:text-4xl font-bold leading-none ${
                      (overview?.disponivel ?? 0) < 0 ? "text-accent-red" : "text-text-primary"
                    }`}
                  >
                    {fmtBRL(overview?.disponivel ?? 0)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onNewTransaction}
                  className="hidden md:inline-flex items-center brut-btn-primary text-xs"
                >
                  + Novo lançamento
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-text-muted border-t border-border-brut/30 pt-2.5">
                <span>
                  Sobra de {prevLabel}:{" "}
                  <strong className="money text-text-primary">
                    {fmtBRL(overview?.sobra_anterior ?? 0)}
                  </strong>
                </span>
                <span>
                  Receitas:{" "}
                  <strong className="money text-text-primary">
                    {fmtBRL(overview?.receita_total ?? 0)}
                  </strong>
                </span>
                <span>
                  Em porquinhos:{" "}
                  <strong className="money text-text-primary">
                    {fmtBRL(overview?.total_saved_in_goals ?? 0)}
                  </strong>
                </span>
              </div>
            </section>

            {/* CTA principal full-width no mobile */}
            <button
              type="button"
              onClick={onNewTransaction}
              className="md:hidden w-full brut-btn-primary text-sm"
            >
              + Novo lançamento
            </button>
          </div>
        )}

        {/* KPIs essenciais (2 colunas no mobile, 4 no desktop) */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
          <MetricCard
            label="Gasto do mês"
            value={totalMonth}
            sub="Competência de vencimento"
          />
          <MetricCard
            label="Faturas abertas"
            value={openInvoicesTotal}
            sub={
              nextOpenInvoice
                ? `Próx. vence ${fmtShortDate(nextOpenInvoice.due_date)}`
                : "Nenhuma em aberto"
            }
          />
          <MetricCard
            label="Assinaturas"
            value={subscriptionsTotal}
            sub={`${subscriptions.length} ativa(s)`}
          />
          <MetricCard
            label="Dívidas ativas"
            value={totalDebts}
            accent={totalDebts > 0 ? "red" : "default"}
            sub={totalDebts > 0 ? "Físicas + instituições" : "Tudo quitado"}
          />
        </div>

        {/* Próxima fatura em aberto com pagamento rápido */}
        {nextOpenInvoice && (
          <section className="brut-card p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-xs font-bold uppercase tracking-wider text-text-muted">
                Próxima fatura
              </span>
              <Link
                to="/invoices"
                className="font-display text-xs font-bold uppercase underline text-text-primary"
              >
                Ver todas
              </Link>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-display text-sm font-bold">
                  {cardNameById.get(nextOpenInvoice.payment_method_id) ??
                    nextOpenInvoice.payment_method_name ??
                    "Cartão"}{" "}
                  · {nextOpenInvoice.ref_month}
                </div>
                <div className="text-xs text-text-muted mt-0.5">
                  Fecha {fmtShortDate(nextOpenInvoice.closing_date)} · Vence{" "}
                  {fmtShortDate(nextOpenInvoice.due_date)}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="money text-base font-bold whitespace-nowrap">
                  {fmtBRL(nextOpenInvoice.total)}
                </span>
                <button
                  type="button"
                  disabled={payInvoiceMut.isPending}
                  onClick={() => payInvoiceMut.mutate(nextOpenInvoice.id)}
                  className="brut-btn-primary !min-h-[36px] !px-3 !py-1.5 text-xs disabled:opacity-60"
                >
                  Pagar
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Charts */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Section title="Gastos por categoria">
            <CategoryPie data={categoryData} />
          </Section>
          <Section title="Variação · últimos 12 meses">
            <MonthlyBar data={overview?.monthly_trend ?? []} />
          </Section>
        </div>

        {/* Paz Financeira */}
        <FinancialPeaceCard />

        {/* Patrimônio */}
        {overview && (
          <NetWorthCard
            value={overview.net_worth}
            totalSaved={overview.total_saved_in_goals}
            totalPhysicalDebt={overview.total_physical_debt}
            totalLegalDebt={overview.total_legal_debt}
          />
        )}

        {/* Cash Flow Forecast */}
        {overview?.cash_flow_projection && overview.cash_flow_projection.length > 0 && (
          <Section title="Fluxo de caixa projetado — próximos 3 meses">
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
        <Section title="Transações do mês">
          <TransactionsList items={transactions} />
        </Section>
      </PageShell>
      <NewTransactionModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
}
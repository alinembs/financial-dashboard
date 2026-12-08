/**
 * Repositório local do dashboard e carryover (porte de
 * api/src/services/dashboard.service.js).
 *
 * Regra de competência (decisão da usuária):
 * - Transações de cartão de crédito (com `invoice_id` vinculado a uma fatura)
 *   contam no mês de VENCIMENTO da fatura (`invoice.ref_month`).
 * - Débito, Pix, dinheiro e outros (`invoice_id === null`) contam no mês da
 *   data da compra (`YYYY-MM` de `transaction.date`).
 * - Essa regra vale de forma coerente para total_spent, by_category,
 *   by_payment_method, subscriptions, monthly_trend, monthly_variation,
 *   cash_flow_projection, parcelamentos_mes e carryover (sobra_anterior).
 *
 * Somas em centavos inteiros; datas sempre no horário local (`todayLocal`).
 */

import type { FinanceDB } from "../db";
import type {
  Category,
  Income,
  Invoice,
  LegalDebtPayment,
  PaymentMethod,
  PhysicalDebtPayment,
  SavingsTransaction,
  Transaction,
} from "../types";
import {
  addMonthsToYearMonth,
  fromCents,
  sumCents,
  todayLocal,
  yearMonthOf,
  type YearMonth,
} from "../../domain/shared";
import { badRequest } from "./errors";

const MONTH_RE = /^\d{4}-\d{2}$/;

const reais = (cents: number): number => Number(fromCents(cents));

function assertMonth(month?: string): YearMonth {
  if (!month) return yearMonthOf(todayLocal());
  if (!MONTH_RE.test(month)) throw badRequest("month deve estar no formato YYYY-MM");
  return month as YearMonth;
}

/** Soma `days` dias a uma data local "YYYY-MM-DD" sem passar por UTC. */
function addDaysLocal(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Mês de competência de uma transação:
 * - cartão (com fatura): `invoice.ref_month` (mês do vencimento da fatura)
 * - demais meios: `YYYY-MM` de `tx.date`
 */
export function effectiveMonth(tx: Transaction, invoiceById: Map<string, Invoice>): YearMonth {
  if (tx.invoice_id) {
    const inv = invoiceById.get(tx.invoice_id);
    if (inv) return inv.ref_month as YearMonth;
  }
  return yearMonthOf(tx.date);
}

interface MonthFlowsCents {
  receitas: number;
  gastos: number;
  aportes: number;
  dividas: number;
  dividas_fisicas: number;
  dividas_juridicas: number;
  comprometido: number;
}

interface Snapshot {
  incomes: Income[];
  transactions: Transaction[];
  invoices: Invoice[];
  invoiceById: Map<string, Invoice>;
  categories: Category[];
  paymentMethods: PaymentMethod[];
  savingsTransactions: SavingsTransaction[];
  physicalPayments: PhysicalDebtPayment[];
  legalPayments: LegalDebtPayment[];
}

async function loadSnapshot(db: FinanceDB): Promise<Snapshot> {
  const [
    incomes,
    transactions,
    invoices,
    categories,
    paymentMethods,
    savingsTransactions,
    physicalPayments,
    legalPayments,
  ] = await Promise.all([
    db.incomes.toArray(),
    db.transactions.toArray(),
    db.invoices.toArray(),
    db.categories.toArray(),
    db.payment_methods.toArray(),
    db.savings_transactions.toArray(),
    db.physical_debt_payments.toArray(),
    db.legal_debt_payments.toArray(),
  ]);

  const invoiceById = new Map<string, Invoice>();
  for (const inv of invoices) invoiceById.set(inv.id, inv);

  return {
    incomes,
    transactions,
    invoices,
    invoiceById,
    categories,
    paymentMethods,
    savingsTransactions,
    physicalPayments,
    legalPayments,
  };
}

function computeMonthFlows(snap: Snapshot, ym: YearMonth): MonthFlowsCents {
  const receitas = sumCents(
    snap.incomes
      .filter((i) => i.is_received && i.received_date.slice(0, 7) === ym)
      .map((i) => i.amount_cents),
  );
  const gastos = sumCents(
    snap.transactions
      .filter((t) => effectiveMonth(t, snap.invoiceById) === ym)
      .map((t) => t.amount_cents),
  );
  const aportes = sumCents(
    snap.savingsTransactions
      .filter((s) => s.type === "deposit" && s.date.slice(0, 7) === ym)
      .map((s) => s.amount_cents),
  );
  const dividas_fisicas = sumCents(
    snap.physicalPayments
      .filter((p) => p.payment_date.slice(0, 7) === ym)
      .map((p) => p.amount_cents),
  );
  const dividas_juridicas = sumCents(
    snap.legalPayments
      .filter((p) => p.payment_date.slice(0, 7) === ym)
      .map((p) => p.amount_paid_cents),
  );
  const dividas = dividas_fisicas + dividas_juridicas;
  return {
    receitas,
    gastos,
    aportes,
    dividas,
    dividas_fisicas,
    dividas_juridicas,
    comprometido: gastos + aportes + dividas,
  };
}

function findEarliestMonth(snap: Snapshot): YearMonth | null {
  let min: string | null = null;
  const consider = (m: string | null | undefined) => {
    if (!m || !MONTH_RE.test(m)) return;
    if (min === null || m < min) min = m;
  };

  for (const i of snap.incomes) consider(i.received_date.slice(0, 7));
  for (const t of snap.transactions) consider(effectiveMonth(t, snap.invoiceById));
  for (const s of snap.savingsTransactions) consider(s.date.slice(0, 7));
  for (const p of snap.physicalPayments) consider(p.payment_date.slice(0, 7));
  for (const p of snap.legalPayments) consider(p.payment_date.slice(0, 7));

  return min as YearMonth | null;
}

function carryoverCents(snap: Snapshot, startYm: YearMonth, endYmExclusive: YearMonth): number {
  let ym = startYm;
  let acc = 0;
  let guard = 0;
  while (ym < endYmExclusive && guard++ < 120) {
    const f = computeMonthFlows(snap, ym);
    acc += f.receitas - f.comprometido;
    ym = addMonthsToYearMonth(ym, 1);
  }
  return acc;
}

export async function carryoverTo(
  db: FinanceDB,
  startYm: string,
  endYmExclusive: string,
): Promise<number> {
  const start = assertMonth(startYm);
  const end = assertMonth(endYmExclusive);
  const snap = await loadSnapshot(db);
  return reais(carryoverCents(snap, start, end));
}

export interface DashboardSummaryResult {
  month: string;
  total_spent: number;
  by_category: Array<{
    id: string | null;
    category: string | null;
    color: string | null;
    icon: string | null;
    total: number;
    percentage: number;
  }>;
  by_payment_method: Array<{
    id: string | null;
    payment_method: string | null;
    type: PaymentMethod["type"] | null;
    color: string | null;
    total: number;
  }>;
  subscriptions_total: number;
  subscriptions_list: Array<
    Omit<Transaction, "amount_cents"> & {
      amount: number;
      category_name: string | null;
      payment_method_name: string | null;
    }
  >;
  active_installments: Array<{
    installment_group_id: string;
    description: string;
    total_amount: number;
    total_parcelas: number;
    remaining: number;
    next_due: string | null;
    remaining_amount: number;
  }>;
  monthly_trend: Array<{ month: string; total: number }>;
  available_balance: number;
  monthly_income: number;
  total_saved_in_goals: number;
  total_physical_debt: number;
  total_legal_debt: number;
  net_worth: number;
  cash_flow_projection: Array<{
    month: string;
    expected_income: number;
    expected_expenses: number;
    debt_payments_due: number;
    net_projection: number;
  }>;
  alerts: {
    physical_debts_due_soon: number;
    legal_debts_due_soon: number;
    goals_near_completion: number;
    overdue_physical_debts: number;
  };
  receita_total: number;
  sobra_anterior: number;
  disponivel: number;
  disponivel_fixo: number;
  disponivel_total: number;
  comprometido: number;
  dividas_pagas_mes: number;
  dividas_fisicas_mes: number;
  dividas_juridicas_mes: number;
  parcelamentos_mes: number;
  aportes_mes: number;
}

export async function getSummary(
  db: FinanceDB,
  month?: string,
  todayOverride?: string,
): Promise<DashboardSummaryResult> {
  const today = todayOverride ?? todayLocal();
  const currentMonth = yearMonthOf(today);
  const monthParam = month ? assertMonth(month) : currentMonth;

  const [snap, savingsGoals, physicalDebtors, legalDebtors] = await Promise.all([
    loadSnapshot(db),
    db.savings_goals.toArray(),
    db.physical_debtors.toArray(),
    db.legal_debtors.toArray(),
  ]);

  const catById = new Map<string, Category>(snap.categories.map((c) => [c.id, c]));
  const pmById = new Map<string, PaymentMethod>(snap.paymentMethods.map((p) => [p.id, p]));

  const monthTxs = snap.transactions.filter(
    (t) => effectiveMonth(t, snap.invoiceById) === monthParam,
  );

  // 1. Total gasto no mês
  const totalSpentCents = sumCents(monthTxs.map((t) => t.amount_cents));
  const total_spent = reais(totalSpentCents);

  // 2. Por categoria
  const byCatMap = new Map<
    string,
    { id: string | null; category: string | null; color: string | null; icon: string | null; cents: number }
  >();
  for (const t of monthTxs) {
    const cat = t.category_id ? catById.get(t.category_id) : undefined;
    const key = cat?.id ?? "__null__";
    const entry = byCatMap.get(key);
    if (entry) {
      entry.cents += t.amount_cents;
    } else {
      byCatMap.set(key, {
        id: cat?.id ?? null,
        category: cat?.name ?? null,
        color: cat?.color ?? null,
        icon: cat?.icon ?? null,
        cents: t.amount_cents,
      });
    }
  }
  const by_category = Array.from(byCatMap.values())
    .sort((a, b) => b.cents - a.cents)
    .map((r) => ({
      id: r.id,
      category: r.category,
      color: r.color,
      icon: r.icon,
      total: reais(r.cents),
      percentage:
        totalSpentCents > 0 ? Math.round((r.cents / totalSpentCents) * 10000) / 100 : 0,
    }));

  // 3. Por forma de pagamento
  const byPmMap = new Map<
    string,
    {
      id: string | null;
      payment_method: string | null;
      type: PaymentMethod["type"] | null;
      color: string | null;
      cents: number;
    }
  >();
  for (const t of monthTxs) {
    const pm = t.payment_method_id ? pmById.get(t.payment_method_id) : undefined;
    const key = pm?.id ?? "__null__";
    const entry = byPmMap.get(key);
    if (entry) {
      entry.cents += t.amount_cents;
    } else {
      byPmMap.set(key, {
        id: pm?.id ?? null,
        payment_method: pm?.name ?? null,
        type: pm?.type ?? null,
        color: pm?.color ?? null,
        cents: t.amount_cents,
      });
    }
  }
  const by_payment_method = Array.from(byPmMap.values())
    .sort((a, b) => b.cents - a.cents)
    .map((r) => ({
      id: r.id,
      payment_method: r.payment_method,
      type: r.type,
      color: r.color,
      total: reais(r.cents),
    }));

  // 4. Assinaturas no mês
  const monthSubs = monthTxs
    .filter((t) => t.type === "subscription")
    .sort((a, b) => b.amount_cents - a.amount_cents);
  const subscriptions_list = monthSubs.map((t) => {
    const { amount_cents, ...rest } = t;
    return {
      ...rest,
      amount: reais(amount_cents),
      category_name: t.category_id ? (catById.get(t.category_id)?.name ?? null) : null,
      payment_method_name: t.payment_method_id
        ? (pmById.get(t.payment_method_id)?.name ?? null)
        : null,
    };
  });
  const subscriptions_total = reais(sumCents(monthSubs.map((t) => t.amount_cents)));

  // 5. Parcelamentos ativos
  const instGroups = new Map<string, Transaction[]>();
  for (const t of snap.transactions) {
    if (t.type !== "installment" || !t.installment_group_id) continue;
    const list = instGroups.get(t.installment_group_id);
    if (list) list.push(t);
    else instGroups.set(t.installment_group_id, [t]);
  }
  const active_installments = Array.from(instGroups.entries())
    .map(([groupId, rows]) => {
      const unpaid = rows.filter((r) => !r.is_paid);
      if (unpaid.length === 0) return null;
      const description = rows.reduce((min, r) => (r.description < min ? r.description : min), rows[0].description);
      const nextDue = unpaid
        .map((r) => r.due_date ?? r.date)
        .reduce((min, d) => (d < min ? d : min), unpaid[0].due_date ?? unpaid[0].date);
      return {
        installment_group_id: groupId,
        description,
        total_amount: reais(sumCents(rows.map((r) => r.amount_cents))),
        total_parcelas: rows.length,
        remaining: unpaid.length,
        next_due: nextDue,
        remaining_amount: reais(sumCents(unpaid.map((r) => r.amount_cents))),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => (a.next_due ?? "").localeCompare(b.next_due ?? ""));

  // 6. Tendência mensal (últimos 12 meses a partir do mês atual local)
  const trendStart = addMonthsToYearMonth(currentMonth, -11);
  const trendMap = new Map<string, number>();
  for (const t of snap.transactions) {
    const m = effectiveMonth(t, snap.invoiceById);
    if (m < trendStart) continue;
    trendMap.set(m, (trendMap.get(m) ?? 0) + t.amount_cents);
  }
  const monthly_trend = Array.from(trendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([m, cents]) => ({ month: m, total: reais(cents) }));

  // 7. Overview financeiro
  const totalSavedCents = sumCents(
    savingsGoals.filter((g) => g.status === "active").map((g) => g.current_amount_cents),
  );
  const totalPhysicalCents = sumCents(
    physicalDebtors.filter((d) => d.status === "active").map((d) => d.current_balance_cents),
  );
  const totalLegalCents = sumCents(
    legalDebtors.filter((d) => d.status === "active").map((d) => d.outstanding_balance_cents),
  );
  const monthlyIncomeCents = sumCents(
    snap.incomes
      .filter((i) => i.is_received && i.received_date.slice(0, 7) === monthParam)
      .map((i) => i.amount_cents),
  );

  const total_saved_in_goals = reais(totalSavedCents);
  const total_physical_debt = reais(totalPhysicalCents);
  const total_legal_debt = reais(totalLegalCents);
  const monthly_income = reais(monthlyIncomeCents);
  const available_balance = reais(monthlyIncomeCents - totalSpentCents);
  const net_worth = reais(totalSavedCents - totalPhysicalCents - totalLegalCents);

  // 8. Alertas (datas locais)
  const in7Days = addDaysLocal(today, 7);
  const alerts = {
    physical_debts_due_soon: physicalDebtors.filter(
      (d) => d.status === "active" && d.due_date !== null && d.due_date >= today && d.due_date <= in7Days,
    ).length,
    legal_debts_due_soon: legalDebtors.filter(
      (d) =>
        d.status === "active" &&
        d.next_due_date !== null &&
        d.next_due_date >= today &&
        d.next_due_date <= in7Days,
    ).length,
    goals_near_completion: savingsGoals.filter(
      (g) =>
        g.status === "active" &&
        g.target_amount_cents > 0 &&
        g.current_amount_cents / g.target_amount_cents >= 0.9,
    ).length,
    overdue_physical_debts: physicalDebtors.filter(
      (d) => d.status === "active" && d.due_date !== null && d.due_date < today,
    ).length,
  };

  // 9. Fluxo de caixa projetado — próximos 3 meses
  const cash_flow_projection = [1, 2, 3].map((offset) => {
    const mKey = addMonthsToYearMonth(currentMonth, offset);
    const incCents = sumCents(
      snap.incomes
        .filter((i) => !i.is_received && i.expected_date !== null && i.expected_date.slice(0, 7) === mKey)
        .map((i) => i.amount_cents),
    );
    const expCents = sumCents(
      snap.transactions
        .filter(
          (t) =>
            (t.type === "subscription" || t.type === "installment") &&
            effectiveMonth(t, snap.invoiceById) === mKey,
        )
        .map((t) => t.amount_cents),
    );
    const debtCents = sumCents(
      legalDebtors
        .filter((d) => d.status === "active" && d.next_due_date !== null && d.next_due_date.slice(0, 7) === mKey)
        .map((d) => d.installment_amount_cents),
    );
    return {
      month: mKey,
      expected_income: reais(incCents),
      expected_expenses: reais(expCents),
      debt_payments_due: reais(debtCents),
      net_projection: reais(incCents - expCents - debtCents),
    };
  });

  // 10. Carryover e saldo disponível
  const firstYm = findEarliestMonth(snap) ?? monthParam;
  const fromYm = firstYm < monthParam ? firstYm : monthParam;
  const sobraAnteriorCents =
    fromYm < monthParam ? carryoverCents(snap, fromYm, monthParam) : 0;
  const flows = computeMonthFlows(snap, monthParam);
  const receitaTotalCents = flows.receitas;
  const disponivelCents = sobraAnteriorCents + receitaTotalCents - flows.comprometido;
  const disponivelFixoCents = totalSavedCents;
  const disponivelTotalCents = disponivelCents + disponivelFixoCents;
  const parcelamentosMesCents = sumCents(
    monthTxs.filter((t) => t.type === "installment").map((t) => t.amount_cents),
  );

  return {
    month: monthParam,
    total_spent,
    by_category,
    by_payment_method,
    subscriptions_total,
    subscriptions_list,
    active_installments,
    monthly_trend,
    available_balance,
    monthly_income,
    total_saved_in_goals,
    total_physical_debt,
    total_legal_debt,
    net_worth,
    cash_flow_projection,
    alerts,
    receita_total: reais(receitaTotalCents),
    sobra_anterior: reais(sobraAnteriorCents),
    disponivel: reais(disponivelCents),
    disponivel_fixo: reais(disponivelFixoCents),
    disponivel_total: reais(disponivelTotalCents),
    comprometido: reais(flows.comprometido),
    dividas_pagas_mes: reais(flows.dividas),
    dividas_fisicas_mes: reais(flows.dividas_fisicas),
    dividas_juridicas_mes: reais(flows.dividas_juridicas),
    parcelamentos_mes: reais(parcelamentosMesCents),
    aportes_mes: reais(flows.aportes),
  };
}

export async function getMonthlyVariation(
  db: FinanceDB,
  months = 12,
  until?: string,
  todayOverride?: string,
): Promise<Array<{ month: string; total: number; variation: number | null }>> {
  const untilMonth =
    until && MONTH_RE.test(until)
      ? (until as YearMonth)
      : yearMonthOf(todayOverride ?? todayLocal());
  const n = Math.min(Math.max(Math.trunc(Number(months)) || 12, 1), 24);

  const [transactions, invoices] = await Promise.all([
    db.transactions.toArray(),
    db.invoices.toArray(),
  ]);
  const invoiceById = new Map<string, Invoice>(invoices.map((i) => [i.id, i]));

  const series: YearMonth[] = [];
  for (let offset = -(n - 1); offset <= 0; offset += 1) {
    series.push(addMonthsToYearMonth(untilMonth, offset));
  }
  const minMonth = series[0];
  const maxMonth = series[series.length - 1];

  const agg = new Map<string, number>();
  for (const t of transactions) {
    const m = effectiveMonth(t, invoiceById);
    if (m < minMonth || m > maxMonth) continue;
    agg.set(m, (agg.get(m) ?? 0) + t.amount_cents);
  }

  let prevCents: number | null = null;
  return series.map((m) => {
    const cents = agg.get(m) ?? 0;
    let variation: number | null = null;
    if (prevCents !== null && prevCents !== 0) {
      variation = Number((((cents - prevCents) / prevCents) * 100).toFixed(2));
    }
    prevCents = cents;
    return {
      month: m,
      total: reais(cents),
      variation,
    };
  });
}

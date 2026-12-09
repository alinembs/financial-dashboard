/**
 * Repositório local de faturas de cartão de crédito.
 *
 * Não existe service equivalente na API (a fatura nasce nesta camada); as regras
 * de data/fatura vêm do domínio pronto em ../../domain/billing — nenhum cálculo
 * de fechamento/vencimento é reimplementado aqui.
 *
 * Contrato: cada função recebe `db` como 1º argumento; dinheiro entra/sai em
 * reais `number`, mas é somado em centavos inteiros.
 */

import type { FinanceDB } from "../db";
import type { Invoice, PaymentMethod, Transaction } from "../types";
import {
  addMonthsToYearMonth,
  fromCents,
  sumCents,
  todayLocal,
  type YearMonth,
} from "../../domain/shared";
import { invoiceFor, invoiceForRefMonth, type Cycle } from "../../domain/billing";
import { badRequest, notFound } from "./errors";
import { transactionApi, type TransactionApi } from "./transactions";

/** Ciclo de um cartão; null quando não é cartão de crédito com ciclo completo. */
export function cycleOf(
  pm: Pick<PaymentMethod, "type" | "closing_day" | "due_day"> | null | undefined,
): Cycle | null {
  if (!pm || pm.type !== "credit_card") return null;
  if (pm.closing_day == null || pm.due_day == null) return null;
  return { closingDay: pm.closing_day, dueDay: pm.due_day };
}

function requireCycle(pm: PaymentMethod | undefined): Cycle {
  const cycle = cycleOf(pm);
  if (!cycle) {
    throw badRequest("Forma de pagamento não é cartão de crédito com ciclo (closing_day/due_day)");
  }
  return cycle;
}

function assertRefMonth(refMonth: string): YearMonth {
  try {
    return addMonthsToYearMonth(refMonth, 0);
  } catch {
    throw badRequest(`ref_month inválido (esperado YYYY-MM): ${String(refMonth)}`);
  }
}

export type InvoiceStatus = "aberta" | "fechada" | "paga";

/** Subtotal de um tipo de lançamento dentro da fatura. */
export interface InvoiceBreakdownItem {
  /** Soma das transações desse tipo, em reais. */
  total: number;
  count: number;
}

export interface InvoiceBreakdown {
  single: InvoiceBreakdownItem;
  installment: InvoiceBreakdownItem;
  subscription: InvoiceBreakdownItem;
}

export interface InvoiceSummary {
  id: string;
  payment_method_id: string;
  /** Nome do cartão; null se o cartão foi removido. */
  payment_method_name: string | null;
  /** Cor do cartão; null quando não definida. */
  payment_method_color: string | null;
  ref_month: string;
  closing_date: string;
  due_date: string;
  is_paid: boolean;
  paid_at: string | null;
  created_at: string;
  /** Soma das transações da fatura, em reais. */
  total: number;
  /** Quantidade de transações lançadas na fatura. */
  items_count: number;
  /** Subtotal por tipo; as somas batem com `total` e as contagens com `items_count`. */
  breakdown: InvoiceBreakdown;
  status: InvoiceStatus;
}

export interface InvoiceFilters {
  paymentMethodId?: string;
  /** "YYYY-MM" de referência da fatura. */
  month?: string;
}

export type InvoiceDetail = InvoiceSummary & { transactions: TransactionApi[] };

function statusOf(invoice: Invoice, today: string = todayLocal()): InvoiceStatus {
  if (invoice.is_paid) return "paga";
  return today < invoice.closing_date ? "aberta" : "fechada";
}

function breakdownOf(transactions: readonly Transaction[]): InvoiceBreakdown {
  const byType: Record<Transaction["type"], number[]> = {
    single: [],
    installment: [],
    subscription: [],
  };
  for (const transaction of transactions) byType[transaction.type].push(transaction.amount_cents);

  const subtotal = (cents: readonly number[]): InvoiceBreakdownItem => ({
    total: Number(fromCents(sumCents(cents))),
    count: cents.length,
  });

  return {
    single: subtotal(byType.single),
    installment: subtotal(byType.installment),
    subscription: subtotal(byType.subscription),
  };
}

function summarize(
  invoice: Invoice,
  transactions: readonly Transaction[],
  pm: Pick<PaymentMethod, "name" | "color"> | undefined,
): InvoiceSummary {
  return {
    id: invoice.id,
    payment_method_id: invoice.payment_method_id,
    payment_method_name: pm?.name ?? null,
    payment_method_color: pm?.color ?? null,
    ref_month: invoice.ref_month,
    closing_date: invoice.closing_date,
    due_date: invoice.due_date,
    is_paid: invoice.is_paid,
    paid_at: invoice.paid_at,
    created_at: invoice.created_at,
    total: Number(fromCents(sumCents(transactions.map((t) => t.amount_cents)))),
    items_count: transactions.length,
    breakdown: breakdownOf(transactions),
    status: statusOf(invoice),
  };
}

function byRefMonthDesc(a: Invoice, b: Invoice): number {
  if (a.ref_month !== b.ref_month) return a.ref_month < b.ref_month ? 1 : -1;
  return a.payment_method_id.localeCompare(b.payment_method_id);
}

/**
 * Devolve a fatura de `refMonth` para o cartão, criando-a se necessário
 * (índice único payment_method_id+ref_month impede duplicata).
 */
export async function ensureInvoice(
  db: FinanceDB,
  paymentMethodId: string,
  refMonth: string,
): Promise<Invoice> {
  const pm = await db.payment_methods.get(paymentMethodId);
  if (!pm) throw notFound("Payment method");
  const cycle = requireCycle(pm);

  const info = invoiceForRefMonth(assertRefMonth(refMonth), cycle);
  const key: [string, string] = [paymentMethodId, info.refMonth];

  const found = await db.invoices.where("[payment_method_id+ref_month]").equals(key).first();
  if (found) return found;

  const invoice: Invoice = {
    id: crypto.randomUUID(),
    payment_method_id: paymentMethodId,
    ref_month: info.refMonth,
    closing_date: info.closingDate,
    due_date: info.dueDate,
    is_paid: false,
    paid_at: null,
    created_at: new Date().toISOString(),
  };

  try {
    await db.invoices.add(invoice);
    return invoice;
  } catch (error) {
    // Corrida: outra escrita criou a mesma fatura (índice único).
    const existing = await db.invoices.where("[payment_method_id+ref_month]").equals(key).first();
    if (existing) return existing;
    throw error;
  }
}

/**
 * Devolve a fatura em que a transação DEVE ser lançada: a de `refMonth` quando
 * está em aberto; se estiver PAGA, avança mês a mês (invoiceForRefMonth) até a
 * primeira fatura não paga, criando-a via ensureInvoice.
 *
 * Fatura paga é imutável — nenhuma transação nova é anexada a ela.
 */
export async function resolveOpenInvoice(
  db: FinanceDB,
  paymentMethodId: string,
  refMonth: string,
): Promise<Invoice> {
  const pm = await db.payment_methods.get(paymentMethodId);
  if (!pm) throw notFound("Payment method");
  const cycle = requireCycle(pm);

  let month = assertRefMonth(refMonth);
  for (;;) {
    const info = invoiceForRefMonth(month, cycle);
    const invoice = await ensureInvoice(db, paymentMethodId, info.refMonth);
    if (!invoice.is_paid) return invoice;
    month = addMonthsToYearMonth(info.refMonth, 1);
  }
}

/**
 * Remove as faturas ABERTAS que ficaram sem transações (faturas pagas nunca são
 * removidas). Quando `paymentMethodId` é informado, só olha as do cartão.
 */
export async function pruneEmptyOpenInvoices(
  db: FinanceDB,
  paymentMethodId?: string,
): Promise<void> {
  const invoices = paymentMethodId
    ? await db.invoices.where("payment_method_id").equals(paymentMethodId).toArray()
    : await db.invoices.toArray();

  for (const invoice of invoices) {
    if (invoice.is_paid) continue;
    const count = await db.transactions.where("invoice_id").equals(invoice.id).count();
    if (count === 0) await db.invoices.delete(invoice.id);
  }
}

export async function listInvoices(
  db: FinanceDB,
  filters: InvoiceFilters = {},
): Promise<InvoiceSummary[]> {
  const invoices = filters.paymentMethodId
    ? await db.invoices.where("payment_method_id").equals(filters.paymentMethodId).toArray()
    : await db.invoices.toArray();

  const selected = filters.month
    ? invoices.filter((invoice) => invoice.ref_month === filters.month)
    : invoices;

  const ids = selected.map((invoice) => invoice.id);
  const transactions = ids.length
    ? await db.transactions.where("invoice_id").anyOf(ids).toArray()
    : [];

  const pmIds = [...new Set(selected.map((invoice) => invoice.payment_method_id))];
  const methods = pmIds.length ? await db.payment_methods.bulkGet(pmIds) : [];
  const pmById = new Map(
    methods.filter((pm): pm is PaymentMethod => Boolean(pm)).map((pm) => [pm.id, pm]),
  );

  const byInvoice = new Map<string, Transaction[]>();
  for (const transaction of transactions) {
    const list = byInvoice.get(transaction.invoice_id ?? "");
    if (list) list.push(transaction);
    else byInvoice.set(transaction.invoice_id ?? "", [transaction]);
  }

  return selected
    .sort(byRefMonthDesc)
    .map((invoice) =>
      summarize(
        invoice,
        byInvoice.get(invoice.id) ?? [],
        pmById.get(invoice.payment_method_id),
      ),
    );
}

export async function getInvoice(db: FinanceDB, id: string): Promise<InvoiceDetail> {
  const invoice = await db.invoices.get(id);
  if (!invoice) throw notFound("Invoice");

  const [transactions, pm] = await Promise.all([
    db.transactions.where("invoice_id").equals(id).toArray(),
    db.payment_methods.get(invoice.payment_method_id),
  ]);
  transactions.sort((a, b) =>
    a.date === b.date ? a.created_at.localeCompare(b.created_at) : a.date < b.date ? -1 : 1,
  );

  return {
    ...summarize(invoice, transactions, pm),
    transactions: transactions.map(transactionApi),
  };
}

async function setPaid(db: FinanceDB, id: string, paid: boolean): Promise<InvoiceSummary> {
  const invoice = await db.invoices.get(id);
  if (!invoice) throw notFound("Invoice");

  await db.transaction("rw", db.invoices, db.transactions, async () => {
    await db.invoices.update(id, {
      is_paid: paid,
      paid_at: paid ? new Date().toISOString() : null,
    });
    await db.transactions.where("invoice_id").equals(id).modify({ is_paid: paid });
  });

  const fresh = await db.invoices.get(id);
  if (!fresh) throw notFound("Invoice");
  const [transactions, pm] = await Promise.all([
    db.transactions.where("invoice_id").equals(id).toArray(),
    db.payment_methods.get(fresh.payment_method_id),
  ]);
  return summarize(fresh, transactions, pm);
}

/** Marca a fatura como paga e TODAS as transações dela como pagas. */
export async function payInvoice(db: FinanceDB, id: string): Promise<InvoiceSummary> {
  return setPaid(db, id, true);
}

/** Desfaz o pagamento da fatura e das transações dela. */
export async function unpayInvoice(db: FinanceDB, id: string): Promise<InvoiceSummary> {
  return setPaid(db, id, false);
}

/**
 * Reatribui as transações do cartão que NÃO estão em fatura paga: recalcula
 * invoice_id/due_date pelo ciclo atual e remove faturas abertas que ficarem
 * vazias. Faturas (e transações) pagas não mudam.
 */
export async function recalculateOpenInvoices(
  db: FinanceDB,
  paymentMethodId: string,
): Promise<void> {
  const pm = await db.payment_methods.get(paymentMethodId);
  if (!pm) throw notFound("Payment method");
  const cycle = requireCycle(pm);

  await db.transaction("rw", db.payment_methods, db.transactions, db.invoices, async () => {
    const invoices = await db.invoices.where("payment_method_id").equals(paymentMethodId).toArray();
    const paidIds = new Set(invoices.filter((invoice) => invoice.is_paid).map((i) => i.id));

    // Faturas não pagas acompanham o ciclo novo (closing_date/due_date); pagas não mudam.
    for (const invoice of invoices) {
      if (invoice.is_paid) continue;
      const info = invoiceForRefMonth(invoice.ref_month, cycle);
      if (invoice.closing_date !== info.closingDate || invoice.due_date !== info.dueDate) {
        await db.invoices.update(invoice.id, {
          closing_date: info.closingDate,
          due_date: info.dueDate,
        });
      }
    }

    const transactions = await db.transactions
      .where("payment_method_id")
      .equals(paymentMethodId)
      .toArray();

    for (const transaction of transactions) {
      if (transaction.invoice_id && paidIds.has(transaction.invoice_id)) continue;
      const info = invoiceFor(transaction.date, cycle);
      // Fatura paga no mês da compra: a transação cai na próxima em aberto.
      const invoice = await resolveOpenInvoice(db, paymentMethodId, info.refMonth);
      if (transaction.invoice_id !== invoice.id || transaction.due_date !== invoice.due_date) {
        await db.transactions.update(transaction.id, {
          invoice_id: invoice.id,
          due_date: invoice.due_date,
        });
      }
    }

    await pruneEmptyOpenInvoices(db, paymentMethodId);
  });
}

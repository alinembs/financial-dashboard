/**
 * Repositório local de transações e parcelamentos (porte de
 * api/src/services/transaction.service.js e installments.service.js, incluindo
 * a função PL/pgSQL create_installments).
 *
 * Contrato: cada função recebe `db` como 1º argumento e os demais argumentos do
 * service sem `userId`. Dinheiro entra em reais (number|string) via toCents e
 * sai em reais `number` nos nomes de campo da API — somas sempre em centavos.
 * Datas sempre "YYYY-MM-DD" (hoje via todayLocal, nunca toISOString).
 */

import type { FinanceDB } from "../db";
import type { PaymentMethod, Transaction, TransactionType } from "../types";
import {
  addMonthsToYearMonth,
  fromCents,
  toCents,
  todayLocal,
  yearMonthOf,
  type YearMonth,
} from "../../domain/shared";
import { installmentPlan, invoiceFor, scheduleMonthly, type Cycle } from "../../domain/billing";
import { badRequest, conflict, notFound } from "./errors";
import { cycleOf, pruneEmptyOpenInvoices, resolveOpenInvoice } from "./invoices";

const uid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

const SUBSCRIPTION_HORIZON_MONTHS = 12;

/** Transação como a API devolvia (`amount` em reais, sem joins). */
export interface TransactionApi {
  id: string;
  type: TransactionType;
  description: string;
  /** Valor em reais. */
  amount: number;
  date: string;
  due_date: string | null;
  category_id: string | null;
  payment_method_id: string | null;
  installment_group_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  is_paid: boolean;
  invoice_id: string | null;
  subscription_group_id: string | null;
  created_at: string;
}

/** Linha de listTransactions: transação + nomes do LEFT JOIN da API. */
export interface TransactionRow extends TransactionApi {
  category_name: string | null;
  category_color: string | null;
  category_icon: string | null;
  payment_method_name: string | null;
  payment_method_type: PaymentMethod["type"] | null;
  payment_method_color: string | null;
}

export function transactionApi(transaction: Transaction): TransactionApi {
  return {
    id: transaction.id,
    type: transaction.type,
    description: transaction.description,
    amount: Number(fromCents(transaction.amount_cents)),
    date: transaction.date,
    due_date: transaction.due_date,
    category_id: transaction.category_id,
    payment_method_id: transaction.payment_method_id,
    installment_group_id: transaction.installment_group_id,
    installment_number: transaction.installment_number,
    installment_total: transaction.installment_total,
    is_paid: transaction.is_paid,
    invoice_id: transaction.invoice_id,
    subscription_group_id: transaction.subscription_group_id,
    created_at: transaction.created_at,
  };
}

export interface TransactionFilters {
  /** "YYYY-MM" da data da compra. */
  month?: string;
  type?: TransactionType;
  category_id?: string;
  payment_method_id?: string;
}

export interface CreateTransactionInput {
  type: TransactionType;
  description: string;
  /** Valor em reais. */
  amount: number | string;
  date: string;
  due_date?: string | null;
  category_id?: string | null;
  payment_method_id?: string | null;
  /** Obrigatório (2..360) quando type === 'installment'. */
  installments_count?: number;
}

export interface InstallmentCreation {
  installment_group_id: string;
  installments: TransactionApi[];
}

export type CreateTransactionResult = TransactionApi | InstallmentCreation;

export interface UpdateTransactionInput {
  description?: string;
  /** Valor em reais. */
  amount?: number | string;
  date?: string;
  due_date?: string | null;
  category_id?: string | null;
  payment_method_id?: string | null;
  is_paid?: boolean;
}

export interface DeleteTransactionOptions {
  /** 'future' remove a ocorrência e as futuras do grupo de assinatura. */
  scope?: "one" | "future";
}

/** Item de getInstallmentsByMonth (mesmo formato do service). */
export interface InstallmentItem {
  id: string;
  description: string;
  /** Valor em reais. */
  amount: number;
  date: string;
  due_date: string | null;
  is_paid: boolean;
  installment_number: number | null;
  installment_total: number | null;
  installment_group_id: string | null;
  category: { id: string; name: string; color: string | null; icon: string | null } | null;
  payment_method: {
    id: string;
    name: string;
    type: PaymentMethod["type"];
    color: string | null;
  } | null;
}

// ── validações ───────────────────────────────────────────────────────────────

function assertDescription(raw: unknown): string {
  const description = typeof raw === "string" ? raw.trim() : "";
  if (!description) throw badRequest("description é obrigatória");
  if (description.length > 255) throw badRequest("description deve ter no máximo 255 caracteres");
  return description;
}

function assertAmount(raw: number | string | undefined, label = "amount"): number {
  let cents: number;
  try {
    cents = toCents(raw as number | string);
  } catch {
    throw badRequest(`${label} inválido`);
  }
  if (cents <= 0) throw badRequest(`${label} deve ser maior que zero`);
  return cents;
}

function assertDate(raw: unknown): string {
  const date = String(raw ?? "");
  try {
    yearMonthOf(date);
  } catch {
    throw badRequest(`date deve estar no formato YYYY-MM-DD: ${date}`);
  }
  return date;
}

function normalizeMonth(month: YearMonth): YearMonth {
  try {
    return addMonthsToYearMonth(month, 0);
  } catch {
    throw badRequest(`month deve estar no formato YYYY-MM: ${String(month)}`);
  }
}

function monthSpan(from: YearMonth, to: YearMonth): number {
  const [fromYear, fromMonth] = normalizeMonth(from).split("-").map(Number);
  const [toYear, toMonth] = normalizeMonth(to).split("-").map(Number);
  return (toYear - fromYear) * 12 + (toMonth - fromMonth);
}

async function assertCategoryExists(db: FinanceDB, categoryId: string | null | undefined) {
  if (!categoryId) return;
  const category = await db.categories.get(categoryId);
  if (!category) throw notFound("Category");
}

async function assertPaymentMethodExists(
  db: FinanceDB,
  paymentMethodId: string | null | undefined,
): Promise<PaymentMethod | undefined> {
  if (!paymentMethodId) return undefined;
  const pm = await db.payment_methods.get(paymentMethodId);
  if (!pm) throw notFound("Payment method");
  return pm;
}

/** Transação em fatura paga não pode ser alterada nem excluída (409). */
async function assertInvoiceNotPaid(
  db: FinanceDB,
  transactions: readonly Transaction[],
): Promise<void> {
  const invoiceIds = [
    ...new Set(transactions.map((t) => t.invoice_id).filter((id): id is string => Boolean(id))),
  ];
  for (const invoiceId of invoiceIds) {
    const invoice = await db.invoices.get(invoiceId);
    if (invoice?.is_paid) {
      throw conflict("Transação pertence a uma fatura paga e não pode ser alterada");
    }
  }
}

// ── leitura ──────────────────────────────────────────────────────────────────

export async function listTransactions(
  db: FinanceDB,
  filters: TransactionFilters = {},
): Promise<TransactionRow[]> {
  let rows = await db.transactions.toArray();

  if (filters.month) {
    const invoices = await db.invoices.toArray();
    const invMonthById = new Map(invoices.map((inv) => [inv.id, inv.ref_month]));
    rows = rows.filter((t) => {
      const m = t.invoice_id ? (invMonthById.get(t.invoice_id) ?? t.date.slice(0, 7)) : t.date.slice(0, 7);
      return m === filters.month;
    });
  }
  if (filters.type) rows = rows.filter((t) => t.type === filters.type);
  if (filters.category_id) rows = rows.filter((t) => t.category_id === filters.category_id);
  if (filters.payment_method_id) {
    rows = rows.filter((t) => t.payment_method_id === filters.payment_method_id);
  }

  rows.sort((a, b) =>
    a.date === b.date ? b.created_at.localeCompare(a.created_at) : a.date < b.date ? 1 : -1,
  );

  const [categories, paymentMethods] = await Promise.all([
    db.categories.toArray(),
    db.payment_methods.toArray(),
  ]);
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const paymentMethodById = new Map(paymentMethods.map((pm) => [pm.id, pm]));

  return rows.map((transaction) => {
    const category = transaction.category_id
      ? categoryById.get(transaction.category_id)
      : undefined;
    const pm = transaction.payment_method_id
      ? paymentMethodById.get(transaction.payment_method_id)
      : undefined;
    return {
      ...transactionApi(transaction),
      category_name: category?.name ?? null,
      category_color: category?.color ?? null,
      category_icon: category?.icon ?? null,
      payment_method_name: pm?.name ?? null,
      payment_method_type: pm?.type ?? null,
      payment_method_color: pm?.color ?? null,
    };
  });
}

/** Parcelas do mês (data da compra), com joins — igual ao service. */
export async function getInstallmentsByMonth(
  db: FinanceDB,
  month?: string,
): Promise<InstallmentItem[]> {
  const refMonth =
    month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : yearMonthOf(todayLocal());

  const all = await db.transactions.where("type").equals("installment").toArray();
  const rows = all.filter((t) => t.date.slice(0, 7) === refMonth);
  rows.sort((a, b) =>
    a.date === b.date
      ? (a.installment_number ?? 0) - (b.installment_number ?? 0)
      : a.date < b.date
        ? -1
        : 1,
  );

  const [categories, paymentMethods] = await Promise.all([
    db.categories.toArray(),
    db.payment_methods.toArray(),
  ]);
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const paymentMethodById = new Map(paymentMethods.map((pm) => [pm.id, pm]));

  return rows.map((row) => {
    const category = row.category_id ? categoryById.get(row.category_id) : undefined;
    const pm = row.payment_method_id ? paymentMethodById.get(row.payment_method_id) : undefined;
    return {
      id: row.id,
      description: row.description,
      amount: Number(fromCents(row.amount_cents)),
      date: row.date,
      due_date: row.due_date,
      is_paid: row.is_paid,
      installment_number: row.installment_number,
      installment_total: row.installment_total,
      installment_group_id: row.installment_group_id,
      category: category
        ? { id: category.id, name: category.name, color: category.color, icon: category.icon }
        : null,
      payment_method: pm ? { id: pm.id, name: pm.name, type: pm.type, color: pm.color } : null,
    };
  });
}

// ── escrita ──────────────────────────────────────────────────────────────────

interface OccurrenceDraft {
  date: string;
  due_date: string | null;
  refMonth: YearMonth | null;
}

async function resolveInvoice(
  db: FinanceDB,
  paymentMethodId: string | null,
  occurrence: OccurrenceDraft,
): Promise<{ invoice_id: string | null; due_date: string | null }> {
  if (!paymentMethodId || !occurrence.refMonth) {
    return { invoice_id: null, due_date: occurrence.due_date };
  }
    const invoice = await resolveOpenInvoice(db, paymentMethodId, occurrence.refMonth);
  return { invoice_id: invoice.id, due_date: invoice.due_date };
}

export async function createTransaction(
  db: FinanceDB,
  data: CreateTransactionInput,
): Promise<CreateTransactionResult> {
  const description = assertDescription(data?.description);
  const date = assertDate(data?.date);
  const amountCents = assertAmount(data?.amount);
  const type = data?.type;
  if (type !== "single" && type !== "subscription" && type !== "installment") {
    throw badRequest("type deve ser: single, subscription ou installment");
  }

  const categoryId = data.category_id ?? null;
  const paymentMethodId = data.payment_method_id ?? null;
  await assertCategoryExists(db, categoryId);
  const pm = await assertPaymentMethodExists(db, paymentMethodId);
  const cycle = cycleOf(pm);

  return db.transaction("rw", db.transactions, db.invoices, db.payment_methods, async () => {
    if (type === "installment") {
      const count = data.installments_count;
      if (!Number.isInteger(count) || (count as number) < 2 || (count as number) > 360) {
        throw badRequest("installments_count deve ser inteiro entre 2 e 360");
      }
      const total = count as number;
      const groupId = uid();
      const plan = installmentPlan(amountCents, total, date, cycle);
      const installments: TransactionApi[] = [];

      for (const parcel of plan) {
        const resolved = await resolveInvoice(db, paymentMethodId, {
          date: parcel.date,
          due_date: parcel.dueDate,
          refMonth: parcel.refMonth,
        });
        const record: Transaction = {
          id: uid(),
          type: "installment",
          description: `${description} (${parcel.number}/${total})`,
          amount_cents: parcel.amountCents,
          date: parcel.date,
          due_date: resolved.due_date,
          category_id: categoryId,
          payment_method_id: paymentMethodId,
          installment_group_id: groupId,
          installment_number: parcel.number,
          installment_total: total,
          is_paid: false,
          invoice_id: resolved.invoice_id,
          subscription_group_id: null,
          subscription_end_month: null,
          created_at: nowIso(),
        };
        await db.transactions.add(record);
        installments.push(transactionApi(record));
      }

      return { installment_group_id: groupId, installments };
    }

    if (type === "subscription") {
      const groupId = uid();
      const untilMonth = addMonthsToYearMonth(
        yearMonthOf(todayLocal()),
        SUBSCRIPTION_HORIZON_MONTHS,
      );
      const count = Math.max(1, monthSpan(yearMonthOf(date), untilMonth) + 1);
      const occurrences = scheduleMonthly(date, count, cycle);
      const created: TransactionApi[] = [];

      for (const occurrence of occurrences) {
        const resolved = await resolveInvoice(db, paymentMethodId, {
          date: occurrence.date,
          due_date: cycle ? occurrence.dueDate : (data.due_date ?? null),
          refMonth: occurrence.refMonth,
        });
        const record: Transaction = {
          id: uid(),
          type: "subscription",
          description,
          amount_cents: amountCents,
          date: occurrence.date,
          due_date: resolved.due_date,
          category_id: categoryId,
          payment_method_id: paymentMethodId,
          installment_group_id: null,
          installment_number: null,
          installment_total: null,
          is_paid: false,
          invoice_id: resolved.invoice_id,
          subscription_group_id: groupId,
          subscription_end_month: null,
          created_at: nowIso(),
        };
        await db.transactions.add(record);
        created.push(transactionApi(record));
      }

      // Como o service devolvia uma linha para 'subscription', devolve a 1ª
      // ocorrência (o grupo fica em subscription_group_id).
      return created[0];
    }

    const invoice = cycle
      ? await resolveOpenInvoice(db, paymentMethodId as string, invoiceFor(date, cycle).refMonth)
      : null;

    const record: Transaction = {
      id: uid(),
      type: "single",
      description,
      amount_cents: amountCents,
      date,
      due_date: invoice ? invoice.due_date : (data.due_date ?? null),
      category_id: categoryId,
      payment_method_id: paymentMethodId,
      installment_group_id: null,
      installment_number: null,
      installment_total: null,
      is_paid: false,
      invoice_id: invoice?.id ?? null,
      subscription_group_id: null,
      subscription_end_month: null,
      created_at: nowIso(),
    };
    await db.transactions.add(record);
    return transactionApi(record);
  });
}

export async function updateTransaction(
  db: FinanceDB,
  id: string,
  data: UpdateTransactionInput,
): Promise<TransactionApi> {
  const patch: Partial<Transaction> = {};
  if (data.description !== undefined) patch.description = assertDescription(data.description);
  if (data.amount !== undefined) patch.amount_cents = assertAmount(data.amount);
  if (data.date !== undefined) patch.date = assertDate(data.date);
  if (data.due_date !== undefined) patch.due_date = data.due_date ?? null;
  if (data.category_id !== undefined) patch.category_id = data.category_id ?? null;
  if (data.payment_method_id !== undefined) {
    patch.payment_method_id = data.payment_method_id ?? null;
  }
  if (data.is_paid !== undefined) patch.is_paid = data.is_paid;

  const touchesInvoice =
    data.date !== undefined || data.amount !== undefined || data.payment_method_id !== undefined;

  // Checagem de fatura paga, resolução da fatura e escrita numa única transação.
  return db.transaction(
    "rw",
    [db.transactions, db.invoices, db.payment_methods, db.categories],
    async () => {
    const existing = await db.transactions.get(id);
    if (!existing) throw notFound("Transaction");
    await assertInvoiceNotPaid(db, [existing]);

    if (data.category_id !== undefined && data.category_id !== null) {
      await assertCategoryExists(db, data.category_id);
    }
    if (data.payment_method_id !== undefined && data.payment_method_id !== null) {
      await assertPaymentMethodExists(db, data.payment_method_id);
    }

    if (touchesInvoice) {
      const nextPaymentMethodId =
        patch.payment_method_id !== undefined ? patch.payment_method_id : existing.payment_method_id;
      const nextDate = patch.date ?? existing.date;
      const pm = nextPaymentMethodId
        ? await db.payment_methods.get(nextPaymentMethodId)
        : undefined;
      const cycle = cycleOf(pm);

      if (cycle && nextPaymentMethodId) {
        const invoice = await resolveOpenInvoice(
          db,
          nextPaymentMethodId,
          invoiceFor(nextDate, cycle).refMonth,
        );
        patch.invoice_id = invoice.id;
        if (data.due_date === undefined) patch.due_date = invoice.due_date;
      } else {
        patch.invoice_id = null;
      }
    }

    await db.transactions.update(id, patch);

    const fresh = await db.transactions.get(id);
    if (!fresh) throw notFound("Transaction");

    // A fatura antiga pode ter ficado vazia depois do movimento.
    if (existing.invoice_id && existing.invoice_id !== fresh.invoice_id) {
      await pruneEmptyOpenInvoices(db, existing.payment_method_id ?? undefined);
    }

      return transactionApi(fresh);
    },
  );
}

export async function deleteTransaction(
  db: FinanceDB,
  id: string,
  options: DeleteTransactionOptions = {},
): Promise<void> {
  await db.transaction("rw", db.transactions, db.invoices, async () => {
    const existing = await db.transactions.get(id);
    if (!existing) throw notFound("Transaction");

    if (options.scope === "future" && existing.subscription_group_id) {
      const group = await db.transactions
        .where("subscription_group_id")
        .equals(existing.subscription_group_id)
        .toArray();
      const targets = group.filter((t) => t.date >= existing.date);
      await assertInvoiceNotPaid(db, targets);
      await db.transactions.bulkDelete(targets.map((t) => t.id));

      const remaining = group.filter((t) => t.date < existing.date);
      if (remaining.length > 0) {
        const endMonth = addMonthsToYearMonth(yearMonthOf(existing.date), -1);
        for (const row of remaining) {
          await db.transactions.update(row.id, { subscription_end_month: endMonth });
        }
      }

      await pruneEmptyOpenInvoices(db, existing.payment_method_id ?? undefined);
      return;
    }

    await assertInvoiceNotPaid(db, [existing]);
    await db.transactions.delete(id);
    if (existing.invoice_id) {
      await pruneEmptyOpenInvoices(db, existing.payment_method_id ?? undefined);
    }
  });
}

export async function deleteInstallmentGroup(
  db: FinanceDB,
  groupId: string,
): Promise<{ deleted: number }> {
  return db.transaction("rw", db.transactions, db.invoices, async () => {
    const rows = await db.transactions.where("installment_group_id").equals(groupId).toArray();
    if (rows.length === 0) throw notFound("Installment group");

    await assertInvoiceNotPaid(db, rows);
    await db.transactions.bulkDelete(rows.map((row) => row.id));
    await pruneEmptyOpenInvoices(db, rows[0].payment_method_id ?? undefined);
    return { deleted: rows.length };
  });
}

/**
 * Estende todos os grupos de assinatura até `untilMonth` (inclusive),
 * acrescentando apenas ocorrências DEPOIS da última existente do grupo
 * (nunca preenche buracos de exclusões 'this') e respeitando
 * `subscription_end_month`. Devolve quantas ocorrências criou.
 */
export async function ensureSubscriptionOccurrences(
  db: FinanceDB,
  untilMonth: string,
): Promise<number> {
  const end = normalizeMonth(untilMonth);

  return db.transaction("rw", db.transactions, db.invoices, db.payment_methods, async () => {
    const all = await db.transactions.where("type").equals("subscription").toArray();

    const groups = new Map<string, Transaction[]>();
    for (const transaction of all) {
      const groupId = transaction.subscription_group_id;
      if (!groupId) continue;
      const list = groups.get(groupId);
      if (list) list.push(transaction);
      else groups.set(groupId, [transaction]);
    }

    let created = 0;

    for (const rows of groups.values()) {
      const first = rows.reduce((a, b) =>
        a.date === b.date ? (a.created_at <= b.created_at ? a : b) : a.date <= b.date ? a : b,
      );
      const lastDate = rows.reduce((max, row) => (row.date > max ? row.date : max), first.date);
      const endMonths = rows
        .map((row) => row.subscription_end_month)
        .filter((m): m is string => m !== null);
      const groupEndMonth =
        endMonths.length > 0 ? endMonths.reduce((a, b) => (a <= b ? a : b)) : null;

      const effectiveEnd =
        groupEndMonth !== null && groupEndMonth < end ? (groupEndMonth as YearMonth) : end;

      const startMonth = yearMonthOf(first.date);
      if (monthSpan(startMonth, effectiveEnd) < 0) continue;

      const pm = first.payment_method_id
        ? await db.payment_methods.get(first.payment_method_id)
        : undefined;
      const cycle: Cycle | null = cycleOf(pm);

      const occurrences = scheduleMonthly(
        first.date,
        monthSpan(startMonth, effectiveEnd) + 1,
        cycle,
      );

      for (const occurrence of occurrences) {
        if (occurrence.date <= lastDate) continue;
        const resolved = await resolveInvoice(db, first.payment_method_id, {
          date: occurrence.date,
          due_date: occurrence.dueDate,
          refMonth: occurrence.refMonth,
        });
        await db.transactions.add({
          id: uid(),
          type: "subscription",
          description: first.description,
          amount_cents: first.amount_cents,
          date: occurrence.date,
          due_date: resolved.due_date,
          category_id: first.category_id,
          payment_method_id: first.payment_method_id,
          installment_group_id: null,
          installment_number: null,
          installment_total: null,
          is_paid: false,
          invoice_id: resolved.invoice_id,
          subscription_group_id: first.subscription_group_id,
          subscription_end_month: groupEndMonth,
          created_at: nowIso(),
        });
        created += 1;
      }
    }

    return created;
  });
}

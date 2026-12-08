#!/usr/bin/env bun
/**
 * Exporta os dados atuais do container Postgres (`financial_db`) para um
 * arquivo JSON no formato de backup do PWA offline (`financial-dashboard-backup`).
 *
 * Uso:
 *   bun run scripts/export-postgres-backup.ts [--container=financial_db] [--out=backup-postgres.json] [--closing-day=25] [--due-day=5]
 *
 * Regras aplicadas:
 * - Valores monetários convertidos em centavos inteiros exatos (`toCents`).
 * - Cartões de crédito recebem `closing_day` e `due_day` padrão (ajustáveis depois
 *   no app em Categorias -> Formas de pagamento).
 * - Faturas são geradas com `invoiceFor` para cada transação de cartão.
 * - Faturas cujo mês de vencimento (`ref_month`) é <= mês atual são marcadas como
 *   pagas (junto com suas transações), conforme decisão da usuária.
 * - O JSON final é validado pelo schema estrito `validateBackup` antes de salvar.
 */

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { toCents, todayLocal, yearMonthOf } from "../frontend/src/domain/shared";
import { invoiceFor } from "../frontend/src/domain/billing";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  backupV1Schema,
  type BackupV1,
} from "../frontend/src/data/backup";
import type {
  Category,
  Income,
  IncomeCategory,
  Invoice,
  LegalDebtor,
  LegalDebtPayment,
  PaymentMethod,
  PhysicalDebtor,
  PhysicalDebtPayment,
  SavingsGoal,
  SavingsTransaction,
  Transaction,
} from "../frontend/src/data/types";

function parseArgs(argv: string[]) {
  const opts = {
    container: "financial_db",
    out: `backup-postgres-${todayLocal()}.json`,
    closingDay: 25,
    dueDay: 5,
  };
  for (const arg of argv) {
    if (arg.startsWith("--container=")) opts.container = arg.slice("--container=".length);
    else if (arg.startsWith("--out=")) opts.out = arg.slice("--out=".length);
    else if (arg.startsWith("--closing-day=")) opts.closingDay = Number(arg.slice("--closing-day=".length));
    else if (arg.startsWith("--due-day=")) opts.dueDay = Number(arg.slice("--due-day=".length));
  }
  return opts;
}

function queryJson<T = Record<string, unknown>>(container: string, sql: string): T[] {
  const wrapped = `SELECT COALESCE(json_agg(t), '[]'::json) FROM (${sql}) t;`;
  const stdout = execFileSync(
    "docker",
    ["exec", "-i", container, "sh", "-c", 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -t -A -v ON_ERROR_STOP=1'],
    { input: wrapped, encoding: "utf8", maxBuffer: 50 * 1024 * 1024 },
  ).trim();
  if (!stdout) return [];
  return JSON.parse(stdout) as T[];
}

function hasColumn(container: string, table: string, column: string): boolean {
  const rows = queryJson<{ ok: boolean }>(
    container,
    `SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = '${table}' AND column_name = '${column}'
    ) AS ok`,
  );
  return Boolean(rows[0]?.ok);
}

function isoTs(val: unknown): string {
  if (!val) return new Date().toISOString();
  const s = String(val);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function isoDate(val: unknown): string | null {
  if (!val) return null;
  const s = String(val);
  return s.slice(0, 10);
}

function cents(val: unknown): number {
  if (val === null || val === undefined) return 0;
  return toCents(String(val));
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const now = new Date().toISOString();
  const currentMonth = yearMonthOf(todayLocal());

  const hasToUsable = hasColumn(opts.container, "savings_transactions", "to_usable");
  const hasClosingDay = hasColumn(opts.container, "payment_methods", "closing_day");
  const hasDueDay = hasColumn(opts.container, "payment_methods", "due_day");
  const hasCreditLimit = hasColumn(opts.container, "payment_methods", "credit_limit");

  const rawCategories = queryJson(opts.container, "SELECT * FROM categories ORDER BY created_at");
  const rawPaymentMethods = queryJson(opts.container, "SELECT * FROM payment_methods ORDER BY created_at");
  const rawTransactions = queryJson(opts.container, "SELECT * FROM transactions ORDER BY date, created_at");
  const rawGoals = queryJson(opts.container, "SELECT * FROM savings_goals ORDER BY created_at");
  const rawSavingsTx = queryJson(opts.container, "SELECT * FROM savings_transactions ORDER BY date, created_at");
  const rawPhysDebtors = queryJson(opts.container, "SELECT * FROM physical_debtors ORDER BY created_at");
  const rawPhysPayments = queryJson(opts.container, "SELECT * FROM physical_debt_payments ORDER BY payment_date, created_at");
  const rawLegalDebtors = queryJson(opts.container, "SELECT * FROM legal_debtors ORDER BY created_at");
  const rawLegalPayments = queryJson(opts.container, "SELECT * FROM legal_debt_payments ORDER BY payment_date, created_at");
  const rawIncomeCats = queryJson(opts.container, "SELECT * FROM income_categories ORDER BY created_at");
  const rawIncomes = queryJson(opts.container, "SELECT * FROM incomes ORDER BY received_date, created_at");

  const categories: Category[] = rawCategories.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    color: r.color ? String(r.color) : null,
    icon: r.icon ? String(r.icon) : null,
    is_default: Boolean(r.is_default),
    created_at: isoTs(r.created_at),
  }));

  const payment_methods: PaymentMethod[] = rawPaymentMethods.map((r) => {
    const type = String(r.type) as PaymentMethod["type"];
    const isCard = type === "credit_card";
    return {
      id: String(r.id),
      name: String(r.name),
      type,
      color: r.color ? String(r.color) : null,
      is_default: Boolean(r.is_default),
      closing_day: isCard ? Number((hasClosingDay && r.closing_day) || opts.closingDay) : null,
      due_day: isCard ? Number((hasDueDay && r.due_day) || opts.dueDay) : null,
      credit_limit_cents:
        isCard && hasCreditLimit && r.credit_limit != null ? cents(r.credit_limit) : null,
      created_at: isoTs(r.created_at),
    };
  });

  const pmById = new Map(payment_methods.map((pm) => [pm.id, pm]));
  const invoiceMap = new Map<string, Invoice>();

  function getOrCreateInvoice(pm: PaymentMethod, txDate: string): Invoice {
    const info = invoiceFor(txDate, {
      closingDay: pm.closing_day!,
      dueDay: pm.due_day!,
    });
    const key = `${pm.id}:${info.refMonth}`;
    let inv = invoiceMap.get(key);
    if (!inv) {
      const isPaid = info.refMonth <= currentMonth;
      inv = {
        id: crypto.randomUUID(),
        payment_method_id: pm.id,
        ref_month: info.refMonth,
        closing_date: info.closingDate,
        due_date: info.dueDate,
        is_paid: isPaid,
        paid_at: isPaid ? now : null,
        created_at: now,
      };
      invoiceMap.set(key, inv);
    }
    return inv;
  }

  const transactions: Transaction[] = rawTransactions.map((r) => {
    const pmId = r.payment_method_id ? String(r.payment_method_id) : null;
    const pm = pmId ? pmById.get(pmId) : undefined;
    const txDate = isoDate(r.date) ?? todayLocal();
    let invoice_id: string | null = null;
    let due_date = isoDate(r.due_date);
    let is_paid = Boolean(r.is_paid);

    if (pm && pm.type === "credit_card" && pm.closing_day && pm.due_day) {
      const inv = getOrCreateInvoice(pm, txDate);
      invoice_id = inv.id;
      due_date = inv.due_date;
      if (inv.is_paid) is_paid = true;
    }

    return {
      id: String(r.id),
      type: String(r.type) as Transaction["type"],
      description: String(r.description ?? ""),
      amount_cents: cents(r.amount),
      date: txDate,
      due_date,
      category_id: r.category_id ? String(r.category_id) : null,
      payment_method_id: pmId,
      installment_group_id: r.installment_group_id ? String(r.installment_group_id) : null,
      installment_number: r.installment_number != null ? Number(r.installment_number) : null,
      installment_total: r.installment_total != null ? Number(r.installment_total) : null,
      is_paid,
      invoice_id,
      subscription_group_id: null,
      subscription_end_month: null,
      created_at: isoTs(r.created_at),
    };
  });

  const invoices: Invoice[] = Array.from(invoiceMap.values()).sort((a, b) =>
    a.ref_month.localeCompare(b.ref_month),
  );

  const savings_goals: SavingsGoal[] = rawGoals.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: r.description ? String(r.description) : null,
    icon: r.icon ? String(r.icon) : null,
    color: r.color ? String(r.color) : null,
    target_amount_cents: cents(r.target_amount),
    current_amount_cents: cents(r.current_amount),
    target_date: isoDate(r.target_date),
    status: String(r.status) as SavingsGoal["status"],
    auto_contribution: Boolean(r.auto_contribution),
    auto_amount_cents: r.auto_amount != null ? cents(r.auto_amount) : null,
    auto_frequency: r.auto_frequency ? (String(r.auto_frequency) as SavingsGoal["auto_frequency"]) : null,
    auto_next_date: isoDate(r.auto_next_date),
    created_at: isoTs(r.created_at),
    updated_at: isoTs(r.updated_at ?? r.created_at),
  }));

  const savings_transactions: SavingsTransaction[] = rawSavingsTx.map((r) => ({
    id: String(r.id),
    goal_id: String(r.goal_id),
    type: String(r.type) as SavingsTransaction["type"],
    amount_cents: cents(r.amount),
    note: r.note ? String(r.note) : null,
    date: isoDate(r.date) ?? todayLocal(),
    is_automatic: Boolean(r.is_automatic),
    to_usable: hasToUsable ? Boolean(r.to_usable) : false,
    created_at: isoTs(r.created_at),
  }));

  const physical_debtors: PhysicalDebtor[] = rawPhysDebtors.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    contact: r.contact ? String(r.contact) : null,
    original_amount_cents: cents(r.original_amount),
    current_balance_cents: cents(r.current_balance),
    due_date: isoDate(r.due_date),
    status: String(r.status) as PhysicalDebtor["status"],
    notes: r.notes ? String(r.notes) : null,
    created_at: isoTs(r.created_at),
    updated_at: isoTs(r.updated_at ?? r.created_at),
  }));

  const physical_debt_payments: PhysicalDebtPayment[] = rawPhysPayments.map((r) => ({
    id: String(r.id),
    debtor_id: String(r.debtor_id),
    amount_cents: cents(r.amount),
    payment_date: isoDate(r.payment_date) ?? todayLocal(),
    note: r.note ? String(r.note) : null,
    created_at: isoTs(r.created_at),
  }));

  const legal_debtors: LegalDebtor[] = rawLegalDebtors.map((r) => ({
    id: String(r.id),
    institution_name: String(r.institution_name),
    debt_type: String(r.debt_type) as LegalDebtor["debt_type"],
    contracted_amount_cents: cents(r.contracted_amount),
    total_installments: Number(r.total_installments),
    current_installment: Number(r.current_installment),
    installment_amount_cents: cents(r.installment_amount),
    outstanding_balance_cents: cents(r.outstanding_balance),
    due_day: r.due_day != null ? Number(r.due_day) : null,
    next_due_date: isoDate(r.next_due_date),
    interest_rate: r.interest_rate != null ? Number(r.interest_rate) : null,
    status: String(r.status) as LegalDebtor["status"],
    notes: r.notes ? String(r.notes) : null,
    created_at: isoTs(r.created_at),
    updated_at: isoTs(r.updated_at ?? r.created_at),
  }));

  const legal_debt_payments: LegalDebtPayment[] = rawLegalPayments.map((r) => ({
    id: String(r.id),
    legal_debtor_id: String(r.legal_debtor_id),
    installment_number: Number(r.installment_number),
    amount_paid_cents: cents(r.amount_paid),
    payment_date: isoDate(r.payment_date) ?? todayLocal(),
    note: r.note ? String(r.note) : null,
    created_at: isoTs(r.created_at),
  }));

  const income_categories: IncomeCategory[] = rawIncomeCats.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    color: r.color ? String(r.color) : null,
    icon: r.icon ? String(r.icon) : null,
    is_default: Boolean(r.is_default),
    created_at: isoTs(r.created_at),
  }));

  const incomes: Income[] = rawIncomes.map((r) => ({
    id: String(r.id),
    category_id: r.category_id ? String(r.category_id) : null,
    type: String(r.type) as Income["type"],
    description: String(r.description ?? ""),
    source: r.source ? String(r.source) : null,
    amount_cents: cents(r.amount),
    received_date: isoDate(r.received_date) ?? isoDate(r.expected_date) ?? todayLocal(),
    is_recurring: Boolean(r.is_recurring),
    recurrence_frequency: r.recurrence_frequency
      ? (String(r.recurrence_frequency) as Income["recurrence_frequency"])
      : null,
    recurrence_group_id: r.recurrence_group_id ? String(r.recurrence_group_id) : null,
    expected_date: isoDate(r.expected_date),
    is_received: Boolean(r.is_received),
    notes: r.notes ? String(r.notes) : null,
    created_at: isoTs(r.created_at),
  }));

  const payload: BackupV1 = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported_at: now,
    data: {
      categories,
      payment_methods,
      transactions,
      invoices,
      savings_goals,
      savings_transactions,
      physical_debtors,
      physical_debt_payments,
      legal_debtors,
      legal_debt_payments,
      income_categories,
      incomes,
    },
  };

  // Valida contra o schema estrito usado pelo app antes de gravar o arquivo.
  backupV1Schema.parse(payload);

  const outPath = resolve(process.cwd(), opts.out);
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  console.log(`[export] Backup válido salvo em: ${outPath}`);
  console.log(
    `[export] Resumo: ${categories.length} categorias, ${payment_methods.length} formas de pagamento, ` +
      `${transactions.length} transações, ${invoices.length} faturas (${invoices.filter((i) => i.is_paid).length} pagas), ` +
      `${incomes.length} receitas, ${savings_goals.length} metas, ${physical_debtors.length} dívidas físicas, ${legal_debtors.length} dívidas jurídicas.`,
  );
}

main();

import { z } from "zod";
import { TABLE_NAMES, type FinanceDB } from "./db";
import type { FinanceDBTables, TableName } from "./types";

export const BACKUP_FORMAT = "financial-dashboard-backup";
export const BACKUP_VERSION = 1;

// ── helpers de validação ─────────────────────────────────────────────────────

const idSchema = z.string().min(1, "id vazio");
/** Datas: "YYYY-MM-DD" */
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "esperado YYYY-MM-DD");
/** Mês de referência: "YYYY-MM" */
const monthSchema = z.string().regex(/^\d{4}-\d{2}$/, "esperado YYYY-MM");
/** Timestamps em ISO string */
const timestampSchema = z.string().min(1, "timestamp vazio");
/** Dinheiro sempre inteiro em centavos. */
const centsSchema = z.number().int("valor monetário deve ser inteiro em centavos");
const dayOfMonthSchema = z.number().int().min(1).max(31);

const nullableString = z.string().nullish();
const nullableId = idSchema.nullish();
const nullableDate = dateSchema.nullish();
const nullableTimestamp = timestampSchema.nullish();
const nullableCents = centsSchema.nullish();

// ── entidades ────────────────────────────────────────────────────────────────

const categorySchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  color: nullableString,
  icon: nullableString,
  is_default: z.boolean(),
  created_at: timestampSchema,
});

const paymentMethodSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  type: z.enum(["credit_card", "debit", "pix", "cash", "other"]),
  color: nullableString,
  is_default: z.boolean(),
  closing_day: dayOfMonthSchema.nullish(),
  due_day: dayOfMonthSchema.nullish(),
  credit_limit_cents: nullableCents,
  created_at: timestampSchema,
});

const transactionSchema = z.object({
  id: idSchema,
  type: z.enum(["single", "subscription", "installment"]),
  description: z.string(),
  amount_cents: centsSchema,
  date: dateSchema,
  due_date: nullableDate,
  category_id: nullableId,
  payment_method_id: nullableId,
  installment_group_id: nullableId,
  installment_number: z.number().int().nullish(),
  installment_total: z.number().int().nullish(),
  is_paid: z.boolean(),
  invoice_id: nullableId,
  subscription_group_id: nullableId,
  created_at: timestampSchema,
});

const invoiceSchema = z.object({
  id: idSchema,
  payment_method_id: idSchema,
  ref_month: monthSchema,
  closing_date: nullableDate,
  due_date: nullableDate,
  is_paid: z.boolean(),
  paid_at: nullableTimestamp,
  created_at: timestampSchema,
});

const savingsGoalSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  description: nullableString,
  icon: nullableString,
  color: nullableString,
  target_amount_cents: centsSchema,
  current_amount_cents: centsSchema,
  target_date: nullableDate,
  status: z.enum(["active", "completed", "cancelled"]),
  auto_contribution: z.boolean(),
  auto_amount_cents: nullableCents,
  auto_frequency: z.enum(["daily", "weekly", "monthly"]).nullish(),
  auto_next_date: nullableDate,
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

const savingsTransactionSchema = z.object({
  id: idSchema,
  goal_id: idSchema,
  type: z.enum(["deposit", "withdrawal"]),
  amount_cents: centsSchema,
  note: nullableString,
  date: dateSchema,
  is_automatic: z.boolean(),
  to_usable: z.boolean(),
  created_at: timestampSchema,
});

const physicalDebtorSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  contact: nullableString,
  original_amount_cents: centsSchema,
  current_balance_cents: centsSchema,
  due_date: nullableDate,
  status: z.enum(["active", "paid", "renegotiated"]),
  notes: nullableString,
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

const physicalDebtPaymentSchema = z.object({
  id: idSchema,
  debtor_id: idSchema,
  amount_cents: centsSchema,
  payment_date: dateSchema,
  note: nullableString,
  created_at: timestampSchema,
});

const legalDebtorSchema = z.object({
  id: idSchema,
  institution_name: z.string().min(1),
  debt_type: z.enum(["loan", "financing", "credit_card", "overdraft", "other"]),
  contracted_amount_cents: centsSchema,
  total_installments: z.number().int().positive(),
  current_installment: z.number().int().positive(),
  installment_amount_cents: centsSchema,
  outstanding_balance_cents: centsSchema,
  due_day: dayOfMonthSchema.nullish(),
  next_due_date: nullableDate,
  interest_rate: z.number().nullish(),
  status: z.enum(["active", "paid", "renegotiated", "defaulted"]),
  notes: nullableString,
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

const legalDebtPaymentSchema = z.object({
  id: idSchema,
  legal_debtor_id: idSchema,
  installment_number: z.number().int(),
  amount_paid_cents: centsSchema,
  payment_date: dateSchema,
  note: nullableString,
  created_at: timestampSchema,
});

const incomeCategorySchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  color: nullableString,
  icon: nullableString,
  is_default: z.boolean(),
  created_at: timestampSchema,
});

const incomeSchema = z.object({
  id: idSchema,
  category_id: nullableId,
  type: z.enum(["salary", "freelance", "rental", "investment", "bonus", "other"]),
  description: z.string(),
  source: nullableString,
  amount_cents: centsSchema,
  received_date: dateSchema,
  is_recurring: z.boolean(),
  recurrence_frequency: z.enum(["weekly", "monthly", "yearly"]).nullish(),
  recurrence_group_id: nullableId,
  expected_date: nullableDate,
  is_received: z.boolean(),
  notes: nullableString,
  created_at: timestampSchema,
});

const entitySchemas = {
  categories: categorySchema,
  payment_methods: paymentMethodSchema,
  transactions: transactionSchema,
  invoices: invoiceSchema,
  savings_goals: savingsGoalSchema,
  savings_transactions: savingsTransactionSchema,
  physical_debtors: physicalDebtorSchema,
  physical_debt_payments: physicalDebtPaymentSchema,
  legal_debtors: legalDebtorSchema,
  legal_debt_payments: legalDebtPaymentSchema,
  income_categories: incomeCategorySchema,
  incomes: incomeSchema,
} as const;

// ── contrato do backup ───────────────────────────────────────────────────────

export interface BackupV1 {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exported_at: string;
  data: { [K in TableName]: FinanceDBTables[K][] };
}

const backupDataSchema = z.object({
  categories: z.array(categorySchema),
  payment_methods: z.array(paymentMethodSchema),
  transactions: z.array(transactionSchema),
  invoices: z.array(invoiceSchema),
  savings_goals: z.array(savingsGoalSchema),
  savings_transactions: z.array(savingsTransactionSchema),
  physical_debtors: z.array(physicalDebtorSchema),
  physical_debt_payments: z.array(physicalDebtPaymentSchema),
  legal_debtors: z.array(legalDebtorSchema),
  legal_debt_payments: z.array(legalDebtPaymentSchema),
  income_categories: z.array(incomeCategorySchema),
  incomes: z.array(incomeSchema),
});

export const backupV1Schema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exported_at: timestampSchema,
  data: backupDataSchema,
});

// ── export ───────────────────────────────────────────────────────────────────

/** Lê todas as tabelas e devolve o objeto de backup (JSON-safe). */
export async function exportBackup(db: FinanceDB): Promise<BackupV1> {
  const data = {} as Record<TableName, unknown[]>;

  await db.transaction(
    "r",
    TABLE_NAMES.map((name) => db.table(name)),
    async () => {
      for (const name of TABLE_NAMES) {
        data[name] = await db.table(name).toArray();
      }
    },
  );

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    data: data as BackupV1["data"],
  };
}

// ── import ───────────────────────────────────────────────────────────────────

function assertBackupHeader(json: unknown): asserts json is Record<string, unknown> {
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw new Error("Backup inválido: o conteúdo não é um objeto JSON.");
  }

  const { format, version } = json as Record<string, unknown>;

  if (version !== BACKUP_VERSION) {
    throw new Error(
      `Backup com versão não suportada: ${String(version)}. Versão suportada: ${BACKUP_VERSION}.`,
    );
  }
  if (format !== BACKUP_FORMAT) {
    throw new Error(
      `Backup com formato inválido: ${String(format)}. Formato esperado: "${BACKUP_FORMAT}".`,
    );
  }
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "(raiz)"}: ${issue.message}`)
    .join("; ");
}

/**
 * Valida o JSON com zod e substitui todo o conteúdo do banco local.
 * Tudo roda numa única transação `rw`: se algo falhar, nada muda.
 */
export async function importBackup(
  db: FinanceDB,
  json: unknown,
  _opts?: { mode: "replace" },
): Promise<void> {
  assertBackupHeader(json);

  const parsed = backupV1Schema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Backup inválido: ${formatIssues(parsed.error)}`);
  }

  const backup = parsed.data as BackupV1;

  await db.transaction(
    "rw",
    TABLE_NAMES.map((name) => db.table(name)),
    async () => {
      for (const name of TABLE_NAMES) {
        const table = db.table(name);
        await table.clear();
        await table.bulkAdd(backup.data[name] as never[]);
      }
    },
  );
}

/** Reexporta os schemas por entidade (útil em testes/consumidores). */
export { entitySchemas };

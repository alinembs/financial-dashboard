import { z } from "zod";
import { TABLE_NAMES, type FinanceDB } from "./db";
import type { FinanceDBTables, TableName } from "./types";

export const BACKUP_FORMAT = "financial-dashboard-backup";
export const BACKUP_VERSION = 1;

// ── helpers de validação ─────────────────────────────────────────────────────

const idSchema = z.string().min(1, "id vazio");

/** Datas: "YYYY-MM-DD" — valida também o calendário real (rejeita 2026-02-30). */
const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "esperado YYYY-MM-DD")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return (
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    );
  }, "data de calendário inválida");

/** Mês de referência: "YYYY-MM" */
const monthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/, "esperado YYYY-MM")
  .refine((value) => {
    const month = Number(value.slice(5, 7));
    return month >= 1 && month <= 12;
  }, "mês inválido");

/** Timestamps em ISO string (aceita "Z" e offsets). */
const timestampSchema = z.string().datetime({ offset: true });

/**
 * Dinheiro sempre inteiro em centavos.
 * - `positiveCents`: espelha os CHECK `amount > 0` do SQL.
 * - `nonNegativeCents`: saldos, metas, valores totais e limites (`>= 0`).
 */
const positiveCents = z
  .number()
  .int("valor monetário deve ser inteiro em centavos")
  .positive("valor monetário deve ser maior que zero");
const nonNegativeCents = z
  .number()
  .int("valor monetário deve ser inteiro em centavos")
  .min(0, "valor monetário não pode ser negativo");
const dayOfMonthSchema = z.number().int().min(1).max(31);

const nullableString = z.string().nullable();
const nullableId = idSchema.nullable();
const nullableDate = dateSchema.nullable();
const nullableTimestamp = timestampSchema.nullable();
const nullableCents = nonNegativeCents.nullable();

// ── entidades ────────────────────────────────────────────────────────────────
// Campos opcionais não existem: ausência falha na validação (`.strict()` também
// rejeita campos desconhecidos).

const categorySchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    color: nullableString,
    icon: nullableString,
    is_default: z.boolean(),
    created_at: timestampSchema,
  })
  .strict();

const paymentMethodSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    type: z.enum(["credit_card", "debit", "pix", "cash", "other"]),
    color: nullableString,
    is_default: z.boolean(),
    closing_day: dayOfMonthSchema.nullable(),
    due_day: dayOfMonthSchema.nullable(),
    credit_limit_cents: nullableCents,
    created_at: timestampSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.type !== "credit_card") return;

    if (value.closing_day === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["closing_day"],
        message: "closing_day é obrigatório quando type === 'credit_card'",
      });
    }
    if (value.due_day === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["due_day"],
        message: "due_day é obrigatório quando type === 'credit_card'",
      });
    }
  });

const transactionSchema = z
  .object({
    id: idSchema,
    type: z.enum(["single", "subscription", "installment"]),
    description: z.string(),
    amount_cents: positiveCents,
    date: dateSchema,
    due_date: nullableDate,
    category_id: nullableId,
    payment_method_id: nullableId,
    installment_group_id: nullableId,
    installment_number: z.number().int().nullable(),
    installment_total: z.number().int().nullable(),
    is_paid: z.boolean(),
    invoice_id: nullableId,
    subscription_group_id: nullableId,
    subscription_end_month: monthSchema.nullable(),
    created_at: timestampSchema,
  })
  .strict();

const invoiceSchema = z
  .object({
    id: idSchema,
    payment_method_id: idSchema,
    ref_month: monthSchema,
    closing_date: dateSchema,
    due_date: dateSchema,
    is_paid: z.boolean(),
    paid_at: nullableTimestamp,
    created_at: timestampSchema,
  })
  .strict();

const savingsGoalSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    description: nullableString,
    icon: nullableString,
    color: nullableString,
    target_amount_cents: nonNegativeCents,
    current_amount_cents: nonNegativeCents,
    target_date: nullableDate,
    status: z.enum(["active", "completed", "cancelled"]),
    auto_contribution: z.boolean(),
    auto_amount_cents: nullableCents,
    auto_frequency: z.enum(["daily", "weekly", "monthly"]).nullable(),
    auto_next_date: nullableDate,
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .strict();

const savingsTransactionSchema = z
  .object({
    id: idSchema,
    goal_id: idSchema,
    type: z.enum(["deposit", "withdrawal"]),
    amount_cents: positiveCents,
    note: nullableString,
    date: dateSchema,
    is_automatic: z.boolean(),
    to_usable: z.boolean(),
    created_at: timestampSchema,
  })
  .strict();

const physicalDebtorSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    contact: nullableString,
    original_amount_cents: nonNegativeCents,
    current_balance_cents: nonNegativeCents,
    due_date: nullableDate,
    status: z.enum(["active", "paid", "renegotiated"]),
    notes: nullableString,
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .strict();

const physicalDebtPaymentSchema = z
  .object({
    id: idSchema,
    debtor_id: idSchema,
    amount_cents: positiveCents,
    payment_date: dateSchema,
    note: nullableString,
    created_at: timestampSchema,
  })
  .strict();

const legalDebtorSchema = z
  .object({
    id: idSchema,
    institution_name: z.string().min(1),
    debt_type: z.enum(["loan", "financing", "credit_card", "overdraft", "other"]),
    contracted_amount_cents: nonNegativeCents,
    total_installments: z.number().int().positive(),
    current_installment: z.number().int().positive(),
    installment_amount_cents: nonNegativeCents,
    outstanding_balance_cents: nonNegativeCents,
    due_day: dayOfMonthSchema.nullable(),
    next_due_date: nullableDate,
    interest_rate: z.number().min(0, "juros não pode ser negativo").nullable(),
    status: z.enum(["active", "paid", "renegotiated", "defaulted"]),
    notes: nullableString,
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .strict();

const legalDebtPaymentSchema = z
  .object({
    id: idSchema,
    legal_debtor_id: idSchema,
    installment_number: z.number().int(),
    amount_paid_cents: positiveCents,
    payment_date: dateSchema,
    note: nullableString,
    created_at: timestampSchema,
  })
  .strict();

const incomeCategorySchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    color: nullableString,
    icon: nullableString,
    is_default: z.boolean(),
    created_at: timestampSchema,
  })
  .strict();

const incomeSchema = z
  .object({
    id: idSchema,
    category_id: nullableId,
    type: z.enum(["salary", "freelance", "rental", "investment", "bonus", "other"]),
    description: z.string(),
    source: nullableString,
    amount_cents: positiveCents,
    received_date: dateSchema,
    is_recurring: z.boolean(),
    recurrence_frequency: z.enum(["weekly", "monthly", "yearly"]).nullable(),
    recurrence_group_id: nullableId,
    expected_date: nullableDate,
    is_received: z.boolean(),
    notes: nullableString,
    created_at: timestampSchema,
  })
  .strict();

const financialPeaceSchema = z
  .object({
    id: z.literal("default"),
    receita_mensal_cents: positiveCents.nullable(),
    gastos_fixos_sem_financiamento_cents: nullableCents,
    parcela_financiamento_cents: nullableCents,
    investimento_mensal_atual_cents: nullableCents,
    reserva_emergencia_atual_cents: nullableCents,
    patrimonio_investido_atual_cents: nullableCents,
    reserva_meta_id: nullableId.optional(),
    updated_at: timestampSchema,
  })
  .strict();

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
  financial_peace: financialPeaceSchema,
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
  financial_peace: z.array(financialPeaceSchema).default([]),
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

/**
 * Repositórios locais (Dexie) de devedores físicos e jurídicos.
 *
 * Porte de `api/src/services/debts.physical.service.js` e
 * `api/src/services/debts.legal.service.js` para o PWA offline (sem servidor e
 * sem usuários).
 *
 * Contrato comum dos repositórios:
 * - 1º argumento é sempre `db: FinanceDB`; os demais são os argumentos do
 *   service original SEM `userId`.
 * - Devolvem o mesmo formato da API (mesmas chaves, ordenação e paginação),
 *   com dinheiro em reais `number` nos nomes de campo da API.
 * - Saldo/status/`next_due_date` que no Postgres são mantidos por TRIGGERS
 *   (`db/02_expand.sql`, `db/03_hardening.sql`) são recalculados aqui, dentro da
 *   mesma `db.transaction("rw", ...)` da escrita.
 */
import { z } from "zod";
import {
  addDays,
  formatIsoDate,
  fromCents,
  parseIsoDate,
  sumCents,
  todayLocal,
  toCents,
} from "../../domain/shared";
import type { FinanceDB } from "../db";
import type {
  LegalDebtPayment,
  LegalDebtor,
  LegalDebtStatus,
  LegalDebtType,
  PhysicalDebtPayment,
  PhysicalDebtor,
  PhysicalDebtStatus,
} from "../types";
import { badRequest, notFound } from "./errors";

// ── helpers ───────────────────────────────────────────────────────────────────

/** Timestamp ISO do instante atual (created_at/updated_at locais). */
const nowIso = (): string => new Date().toISOString();

const newId = (): string => crypto.randomUUID();

/**
 * Linha local (dinheiro em `*_cents` inteiros) no formato da API: cada campo
 * `x_cents` vira `x` em reais `number`.
 */
export type MoneyOut<T> = {
  [K in keyof T as K extends `${infer B}_cents` ? B : K]: K extends `${string}_cents`
    ? null extends T[K]
      ? number | null
      : number
    : T[K];
};

export function moneyOut<T extends object>(row: T): MoneyOut<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (key.endsWith("_cents")) {
      out[key.slice(0, -"_cents".length)] =
        value === null || value === undefined ? null : Number(fromCents(value as number));
    } else {
      out[key] = value;
    }
  }
  return out as MoneyOut<T>;
}

const dateString = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "date must be in YYYY-MM-DD format");

/** Dinheiro de entrada: reais em `number` ou `string`, sempre positivo. */
const moneyInput = z.union([z.number(), z.string()]).refine(
  (value) => {
    try {
      return toCents(value) > 0;
    } catch {
      return false;
    }
  },
  { message: "amount must be a positive number" },
);

const PaginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

function parseInput<S extends z.ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) throw badRequest("Dados inválidos", result.error.issues);
  return result.data;
}

/** Ordenação `ASC NULLS LAST` do Postgres. */
function compareDatesAscNullsLast(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

/** Ordenação `DESC` por data (tiebreak por `created_at` DESC). */
function compareDatesDesc(
  a: { payment_date: string; created_at: string },
  b: { payment_date: string; created_at: string },
): number {
  if (a.payment_date !== b.payment_date) return a.payment_date < b.payment_date ? 1 : -1;
  return a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0;
}

/**
 * Porte de `calcNextDueDate` do service: próximo vencimento no mês seguinte ao
 * de `fromDate` (ou do mês corrente), com o dia limitado a 28.
 */
function calcNextDueDate(dueDay: number, fromDate?: string | null): string {
  const base = fromDate ? parseIsoDate(fromDate) : parseIsoDate(todayLocal());
  const totalMonths = base.y * 12 + (base.m - 1) + 1;
  const year = Math.floor(totalMonths / 12);
  const month = totalMonths - year * 12 + 1;
  return formatIsoDate(year, month, Math.min(dueDay, 28));
}

// ── devedores físicos ─────────────────────────────────────────────────────────

const PHYSICAL_STATUSES = ["active", "paid", "renegotiated"] as const;

const CreatePhysicalSchema = z.object({
  name: z.string().min(1),
  contact: z.string().optional(),
  original_amount: moneyInput,
  due_date: dateString.optional(),
  notes: z.string().optional(),
});

const UpdatePhysicalSchema = z
  .object({
    name: z.string().min(1).optional(),
    contact: z.string().optional(),
    due_date: dateString.optional(),
    notes: z.string().optional(),
    status: z.enum(PHYSICAL_STATUSES).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one field must be provided",
  });

const PayPhysicalSchema = z.object({
  amount: moneyInput,
  payment_date: dateString.optional(),
  note: z.string().optional(),
});

const ListPhysicalSchema = z.object({
  status: z.enum(PHYSICAL_STATUSES).optional(),
});

export type PhysicalPaymentOut = MoneyOut<PhysicalDebtPayment> & { balance_after: number };

async function getPhysicalOwned(db: FinanceDB, id: string): Promise<PhysicalDebtor> {
  const debt = await db.physical_debtors.get(id);
  if (!debt) throw notFound("Physical debt");
  return debt;
}

/**
 * `balance_after` da window function do service: `original_amount` menos o
 * acumulado das parcelas em ordem `payment_date ASC, created_at ASC`. Devolve os
 * pagamentos em ordem `payment_date DESC, created_at DESC` (como a query).
 */
function physicalPaymentsWithBalance(
  payments: PhysicalDebtPayment[],
  originalAmountCents: number,
): PhysicalPaymentOut[] {
  const ascending = [...payments].sort((a, b) => compareDatesDesc(b, a));
  let cumulative = 0;
  const balanceById = new Map<string, number>();
  for (const payment of ascending) {
    cumulative += payment.amount_cents;
    balanceById.set(payment.id, originalAmountCents - cumulative);
  }
  return [...payments].sort(compareDatesDesc).map((payment) => ({
    ...moneyOut(payment),
    balance_after: Number(fromCents(balanceById.get(payment.id) ?? 0)),
  }));
}

export async function listDebts(
  db: FinanceDB,
  filters: { status?: PhysicalDebtStatus } = {},
): Promise<MoneyOut<PhysicalDebtor>[]> {
  const { status } = parseInput(ListPhysicalSchema, filters ?? {});
  const rows = status
    ? await db.physical_debtors.where("status").equals(status).toArray()
    : await db.physical_debtors.toArray();

  return rows
    .sort(
      (a, b) =>
        compareDatesAscNullsLast(a.due_date, b.due_date) ||
        (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0),
    )
    .map(moneyOut);
}

export async function createDebt(db: FinanceDB, data: unknown): Promise<MoneyOut<PhysicalDebtor>> {
  const input = parseInput(CreatePhysicalSchema, data);
  const amountCents = toCents(input.original_amount);
  const now = nowIso();

  const row: PhysicalDebtor = {
    id: newId(),
    name: input.name,
    contact: input.contact ?? null,
    original_amount_cents: amountCents,
    current_balance_cents: amountCents,
    due_date: input.due_date ?? null,
    status: "active",
    notes: input.notes ?? null,
    created_at: now,
    updated_at: now,
  };

  await db.physical_debtors.add(row);
  return moneyOut(row);
}

export async function getDebt(
  db: FinanceDB,
  id: string,
): Promise<MoneyOut<PhysicalDebtor> & { payments: PhysicalPaymentOut[] }> {
  const debt = await getPhysicalOwned(db, id);
  const payments = await db.physical_debt_payments.where("debtor_id").equals(id).toArray();

  return {
    ...moneyOut(debt),
    payments: physicalPaymentsWithBalance(payments, debt.original_amount_cents),
  };
}

export async function updateDebt(
  db: FinanceDB,
  id: string,
  data: unknown,
): Promise<MoneyOut<PhysicalDebtor>> {
  const debt = await getPhysicalOwned(db, id);
  const input = parseInput(UpdatePhysicalSchema, data);

  const patch: Partial<PhysicalDebtor> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.contact !== undefined) patch.contact = input.contact;
  if (input.due_date !== undefined) patch.due_date = input.due_date;
  if (input.notes !== undefined) patch.notes = input.notes;
  if (input.status !== undefined) patch.status = input.status;

  if (Object.keys(patch).length === 0) return moneyOut(debt);

  patch.updated_at = nowIso();
  await db.physical_debtors.update(id, patch);
  return moneyOut({ ...debt, ...patch });
}

export async function deleteDebt(db: FinanceDB, id: string, confirm = false): Promise<void> {
  // ON DELETE CASCADE de physical_debt_payments, na mesma transação.
  await db.transaction("rw", db.physical_debtors, db.physical_debt_payments, async () => {
    const debt = await getPhysicalOwned(db, id);
    if (debt.status !== "paid" && !confirm) {
      throw badRequest("Add ?confirm=true to delete an active debt");
    }

    await db.physical_debt_payments.where("debtor_id").equals(id).delete();
    await db.physical_debtors.delete(id);
  });
}

export async function addPayment(
  db: FinanceDB,
  debtorId: string,
  data: unknown,
): Promise<{
  payment: MoneyOut<PhysicalDebtPayment>;
  debt: { id: string; current_balance: number; status: PhysicalDebtStatus };
}> {
  const input = parseInput(PayPhysicalSchema, data);
  const amountCents = toCents(input.amount);

  return db.transaction("rw", db.physical_debtors, db.physical_debt_payments, async () => {
    const debt = await getPhysicalOwned(db, debtorId);
    if (debt.status === "paid") throw badRequest("Debt is already paid");
    if (amountCents > debt.current_balance_cents) {
      throw badRequest(
        `Amount exceeds balance. Remaining: ${fromCents(debt.current_balance_cents)}`,
      );
    }

    const now = nowIso();
    const payment: PhysicalDebtPayment = {
      id: newId(),
      debtor_id: debtorId,
      amount_cents: amountCents,
      payment_date: input.payment_date ?? todayLocal(),
      note: input.note ?? null,
      created_at: now,
    };

    await db.physical_debt_payments.add(payment);

    // TRIGGER trg_debtor_balance: saldo = original - SUM(pagamentos).
    const payments = await db.physical_debt_payments.where("debtor_id").equals(debtorId).toArray();
    const balanceCents = Math.max(
      0,
      debt.original_amount_cents - sumCents(payments.map((p) => p.amount_cents)),
    );
    const status: PhysicalDebtStatus =
      balanceCents <= 0 && debt.status === "active" ? "paid" : debt.status;

    await db.physical_debtors.update(debtorId, {
      current_balance_cents: balanceCents,
      status,
      updated_at: now,
    });

    return {
      payment: moneyOut(payment),
      debt: { id: debtorId, current_balance: Number(fromCents(balanceCents)), status },
    };
  });
}

export async function listPayments(
  db: FinanceDB,
  debtorId: string,
  page = 1,
  limit = 20,
): Promise<{ rows: PhysicalPaymentOut[]; total: number }> {
  const { page: safePage, limit: safeLimit } = parseInput(PaginationSchema, { page, limit });
  const debt = await getPhysicalOwned(db, debtorId);
  const payments = await db.physical_debt_payments.where("debtor_id").equals(debtorId).toArray();

  const rows = physicalPaymentsWithBalance(payments, debt.original_amount_cents);
  const offset = (safePage - 1) * safeLimit;

  return { rows: rows.slice(offset, offset + safeLimit), total: payments.length };
}

export async function upcomingAlerts(db: FinanceDB): Promise<MoneyOut<PhysicalDebtor>[]> {
  const start = todayLocal();
  const end = addDays(start, 7);

  const rows = await db.physical_debtors.where("status").equals("active").toArray();

  return rows
    .filter((debt) => debt.due_date !== null && debt.due_date >= start && debt.due_date <= end)
    .sort((a, b) => compareDatesAscNullsLast(a.due_date, b.due_date))
    .map(moneyOut);
}

// ── devedores jurídicos ───────────────────────────────────────────────────────

const LEGAL_TYPES = ["loan", "financing", "credit_card", "overdraft", "other"] as const;
// `cancelled` fica de fora: o CHECK do banco não aceita esse status e o local
// também não (a exclusão de dívida jurídica é real — ver deleteLegalDebt).
const LEGAL_UPDATE_STATUSES = ["active", "paid", "renegotiated", "defaulted"] as const;

const CreateLegalSchema = z.object({
  institution_name: z.string().min(1),
  debt_type: z.enum(LEGAL_TYPES, {
    required_error: "debt_type is required",
    invalid_type_error: `debt_type must be one of: ${LEGAL_TYPES.join(", ")}`,
  }),
  contracted_amount: moneyInput,
  total_installments: z.number().int().positive(),
  installment_amount: moneyInput,
  due_day: z.number().int().min(1).max(31),
  interest_rate: z.number().min(0).optional(),
  notes: z.string().optional(),
});

const UpdateLegalSchema = z
  .object({
    institution_name: z.string().min(1).optional(),
    notes: z.string().optional(),
    due_day: z.number().int().min(1).max(31).optional(),
    status: z
      .enum(LEGAL_UPDATE_STATUSES, {
        invalid_type_error: `status must be one of: ${LEGAL_UPDATE_STATUSES.join(", ")}`,
      })
      .optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one field must be provided for update",
  });

const PayLegalSchema = z.object({
  installment_number: z.number().int().positive(),
  amount_paid: moneyInput,
  payment_date: dateString.optional(),
  note: z.string().optional(),
});

const ListLegalSchema = z.object({
  status: z.enum([...LEGAL_UPDATE_STATUSES, "cancelled"]).optional(),
  type: z.enum(LEGAL_TYPES).optional(),
});

export type LegalDebtRowOut = MoneyOut<LegalDebtor>;

/** Campos enxutos devolvidos por alerts/summary (SELECT parcial do service). */
type LegalDebtAlertOut = {
  id: string;
  institution_name: string;
  installment_amount: number;
  next_due_date: string | null;
  current_installment: number;
  total_installments: number;
  debt_type: LegalDebtType;
};

function toLegalAlert(debt: LegalDebtor): LegalDebtAlertOut {
  return {
    id: debt.id,
    institution_name: debt.institution_name,
    installment_amount: Number(fromCents(debt.installment_amount_cents)),
    next_due_date: debt.next_due_date,
    current_installment: debt.current_installment,
    total_installments: debt.total_installments,
    debt_type: debt.debt_type,
  };
}

async function getLegalOwned(db: FinanceDB, id: string): Promise<LegalDebtor> {
  const debt = await db.legal_debtors.get(id);
  if (!debt) throw notFound("Legal debt");
  return debt;
}

export async function listLegalDebts(
  db: FinanceDB,
  filters: { status?: LegalDebtStatus | "cancelled"; type?: LegalDebtType } = {},
): Promise<LegalDebtRowOut[]> {
  const { status, type } = parseInput(ListLegalSchema, filters ?? {});
  const rows = status
    ? await db.legal_debtors
        .where("status")
        .equals(status as LegalDebtStatus)
        .toArray()
    : await db.legal_debtors.toArray();

  return rows
    .filter((debt) => (type ? debt.debt_type === type : true))
    .sort((a, b) => compareDatesAscNullsLast(a.next_due_date, b.next_due_date))
    .map(moneyOut);
}

export async function createLegalDebt(db: FinanceDB, data: unknown): Promise<LegalDebtRowOut> {
  const input = parseInput(CreateLegalSchema, data);
  const contractedCents = toCents(input.contracted_amount);
  const now = nowIso();

  const row: LegalDebtor = {
    id: newId(),
    institution_name: input.institution_name,
    debt_type: input.debt_type,
    contracted_amount_cents: contractedCents,
    total_installments: input.total_installments,
    current_installment: 1,
    installment_amount_cents: toCents(input.installment_amount),
    outstanding_balance_cents: contractedCents,
    due_day: input.due_day,
    next_due_date: calcNextDueDate(input.due_day),
    interest_rate: input.interest_rate ?? null,
    status: "active",
    notes: input.notes ?? null,
    created_at: now,
    updated_at: now,
  };

  await db.legal_debtors.add(row);
  return moneyOut(row);
}

export async function getLegalDebt(
  db: FinanceDB,
  id: string,
): Promise<LegalDebtRowOut & { payments: MoneyOut<LegalDebtPayment>[] }> {
  const debt = await getLegalOwned(db, id);
  const payments = await db.legal_debt_payments.where("legal_debtor_id").equals(id).toArray();

  return {
    ...moneyOut(debt),
    payments: payments.sort(compareDatesDesc).map(moneyOut),
  };
}

export async function updateLegalDebt(
  db: FinanceDB,
  id: string,
  data: unknown,
): Promise<LegalDebtRowOut> {
  const debt = await getLegalOwned(db, id);
  const input = parseInput(UpdateLegalSchema, data);

  const patch: Partial<LegalDebtor> = {};
  if (input.institution_name !== undefined) patch.institution_name = input.institution_name;
  if (input.notes !== undefined) patch.notes = input.notes;
  if (input.due_day !== undefined) patch.due_day = input.due_day;
  if (input.status !== undefined) patch.status = input.status;
  // Recalcula next_due_date se due_day mudou (base = vencimento atual).
  if (input.due_day !== undefined) {
    patch.next_due_date = calcNextDueDate(input.due_day, debt.next_due_date);
  }

  if (Object.keys(patch).length === 0) return moneyOut(debt);

  patch.updated_at = nowIso();
  await db.legal_debtors.update(id, patch);
  return moneyOut({ ...debt, ...patch });
}

/**
 * DECISÃO (FIN-T5c): exclusão REAL da dívida e dos seus pagamentos numa
 * transação. O service gravava `status = 'cancelled'`, valor que o CHECK do
 * banco (e o tipo local `LegalDebtStatus`) não aceita.
 */
export async function deleteLegalDebt(db: FinanceDB, id: string): Promise<{ id: string }> {
  await db.transaction("rw", db.legal_debtors, db.legal_debt_payments, async () => {
    await getLegalOwned(db, id);
    await db.legal_debt_payments.where("legal_debtor_id").equals(id).delete();
    await db.legal_debtors.delete(id);
  });

  return { id };
}

export async function payLegalDebt(
  db: FinanceDB,
  debtId: string,
  data: unknown,
): Promise<{ payment: MoneyOut<LegalDebtPayment>; debt: LegalDebtRowOut }> {
  const input = parseInput(PayLegalSchema, data);
  const amountCents = toCents(input.amount_paid);

  return db.transaction("rw", db.legal_debtors, db.legal_debt_payments, async () => {
    const debt = await getLegalOwned(db, debtId);
    if (debt.status !== "active") throw badRequest("Cannot pay an inactive debt");

    const now = nowIso();
    const payment: LegalDebtPayment = {
      id: newId(),
      legal_debtor_id: debtId,
      installment_number: input.installment_number,
      amount_paid_cents: amountCents,
      payment_date: input.payment_date ?? todayLocal(),
      note: input.note ?? null,
      created_at: now,
    };

    await db.legal_debt_payments.add(payment);

    // TRIGGER trg_legal_balance: saldo = contracted - SUM(pagamentos),
    // nunca negativo (CHECK chk_legal_outstanding_nonneg).
    const payments = await db.legal_debt_payments.where("legal_debtor_id").equals(debtId).toArray();
    const balanceCents = Math.max(
      0,
      debt.contracted_amount_cents - sumCents(payments.map((p) => p.amount_paid_cents)),
    );

    const newInstallment = debt.current_installment + 1;
    const finished = newInstallment > debt.total_installments || balanceCents <= 0;
    const status: LegalDebtStatus = finished ? "paid" : "active";
    const nextDueDate = finished
      ? null
      : debt.due_day === null
        ? debt.next_due_date
        : calcNextDueDate(debt.due_day, debt.next_due_date);

    const patch: Partial<LegalDebtor> = {
      current_installment: newInstallment,
      outstanding_balance_cents: balanceCents,
      status,
      next_due_date: nextDueDate,
      updated_at: now,
    };
    await db.legal_debtors.update(debtId, patch);

    return {
      payment: moneyOut(payment),
      debt: moneyOut({ ...debt, ...patch }),
    };
  });
}

export async function listLegalDebtPayments(
  db: FinanceDB,
  debtId: string,
  page = 1,
  limit = 20,
): Promise<{ rows: MoneyOut<LegalDebtPayment>[]; total: number }> {
  const { page: safePage, limit: safeLimit } = parseInput(PaginationSchema, { page, limit });
  await getLegalOwned(db, debtId);

  const payments = await db.legal_debt_payments.where("legal_debtor_id").equals(debtId).toArray();
  const offset = (safePage - 1) * safeLimit;

  return {
    rows: payments
      .sort(compareDatesDesc)
      .slice(offset, offset + safeLimit)
      .map(moneyOut),
    total: payments.length,
  };
}

export async function alertsUpcomingLegalDebts(db: FinanceDB): Promise<LegalDebtAlertOut[]> {
  const start = todayLocal();
  const end = addDays(start, 7);

  const rows = await db.legal_debtors.where("status").equals("active").toArray();

  return rows
    .filter(
      (debt) =>
        debt.next_due_date !== null && debt.next_due_date >= start && debt.next_due_date <= end,
    )
    .sort((a, b) => compareDatesAscNullsLast(a.next_due_date, b.next_due_date))
    .map(toLegalAlert);
}

export async function summaryLegalDebts(db: FinanceDB): Promise<{
  total_legal_debt: number;
  active_count: number;
  by_type: { debt_type: LegalDebtType; total: number; count: number }[];
  next_payments: LegalDebtAlertOut[];
}> {
  const active = await db.legal_debtors.where("status").equals("active").toArray();

  const totalCents = sumCents(active.map((debt) => debt.outstanding_balance_cents));

  const byTypeCents = new Map<LegalDebtType, { totalCents: number; count: number }>();
  for (const debt of active) {
    const current = byTypeCents.get(debt.debt_type) ?? { totalCents: 0, count: 0 };
    byTypeCents.set(debt.debt_type, {
      totalCents: current.totalCents + debt.outstanding_balance_cents,
      count: current.count + 1,
    });
  }

  const byType = [...byTypeCents.entries()]
    .map(([debt_type, value]) => ({ debt_type, ...value }))
    .sort((a, b) => b.totalCents - a.totalCents)
    .map(({ debt_type, totalCents: cents, count }) => ({
      debt_type,
      total: Number(fromCents(cents)),
      count,
    }));

  const nextPayments = active
    .filter((debt) => debt.next_due_date !== null)
    .sort((a, b) => compareDatesAscNullsLast(a.next_due_date, b.next_due_date))
    .slice(0, 5)
    .map(toLegalAlert);

  return {
    total_legal_debt: Number(fromCents(totalCents)),
    active_count: active.length,
    by_type: byType,
    next_payments: nextPayments,
  };
}

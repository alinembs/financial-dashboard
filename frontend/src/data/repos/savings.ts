/**
 * Repositório local (Dexie) das metas de poupança ("porquinhos").
 *
 * Porte de `api/src/services/savings.service.js` para o PWA offline (sem
 * servidor e sem usuários).
 *
 * Contrato comum dos repositórios:
 * - 1º argumento é sempre `db: FinanceDB`; os demais são os argumentos do
 *   service original SEM `userId`.
 * - Devolvem o mesmo formato da API (mesmas chaves, ordenação e paginação),
 *   com dinheiro em reais `number` nos nomes de campo da API.
 * - O saldo da meta (`current_amount`) e o status que no Postgres são mantidos
 *   pelo TRIGGER `trg_savings_balance` (`db/02_expand.sql`) são recalculados
 *   aqui, dentro da mesma `db.transaction("rw", ...)` da escrita, incluindo a
 *   coluna `to_usable` de `savings_transactions` (`db/04_carryover.sql`).
 */
import { z } from "zod";
import { fromCents, sumCents, todayLocal, toCents } from "../../domain/shared";
import type { FinanceDB } from "../db";
import type {
  SavingsGoal,
  SavingsGoalStatus,
  SavingsTransaction,
  SavingsTransactionType,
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

/** Ordenação `DESC` por data (tiebreak por `created_at` DESC). */
function compareDatesDesc(
  a: { date: string; created_at: string },
  b: { date: string; created_at: string },
): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0;
}

// ── validação (equivalente a api/src/validators/savings.validators.js) ────────

const CreateGoalSchema = z
  .object({
    name: z.string().min(1),
    description: z.string().optional(),
    icon: z.string().optional(),
    color: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .optional(),
    target_amount: moneyInput,
    target_date: dateString.optional().refine((d) => !d || d >= todayLocal(), {
      message: "target_date must be today or in the future",
    }),
    auto_contribution: z.boolean().default(false),
    auto_amount: moneyInput.optional(),
    auto_frequency: z.enum(["daily", "weekly", "monthly"]).optional(),
  })
  .refine((d) => !d.auto_contribution || (d.auto_amount && d.auto_frequency), {
    message: "auto_amount and auto_frequency are required when auto_contribution is true",
  });

const UpdateGoalSchema = z
  .object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    icon: z.string().optional(),
    color: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .optional(),
    target_amount: moneyInput.optional(),
    target_date: dateString.optional(),
    auto_contribution: z.boolean().optional(),
    auto_amount: moneyInput.optional(),
    auto_frequency: z.enum(["daily", "weekly", "monthly"]).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one field must be provided for update",
  });

const DepositSchema = z.object({
  amount: moneyInput,
  note: z.string().optional(),
  date: dateString.optional(),
  is_automatic: z.boolean().default(false),
});

const WithdrawSchema = z.object({
  amount: moneyInput,
  note: z.string().optional(),
  date: dateString.optional(),
  to_usable: z.boolean().default(false),
});

const DeleteGoalSchema = z.object({
  confirm_withdrawal: z.boolean().optional(),
});

const GoalQuerySchema = z.object({
  status: z.enum(["active", "completed", "cancelled"]).optional(),
});

const TxQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  type: z.enum(["deposit", "withdrawal"]).optional(),
});

// ── helpers de domínio ────────────────────────────────────────────────────────

async function getOwned(db: FinanceDB, id: string): Promise<SavingsGoal> {
  const goal = await db.savings_goals.get(id);
  if (!goal) throw notFound("Savings goal");
  return goal;
}

/**
 * TRIGGER `trg_savings_balance`: `current_amount` = SUM(depósitos) - SUM(saques)
 * e status vira `completed` ao atingir a meta (só a partir de `active`).
 */
async function recalcGoal(db: FinanceDB, goal: SavingsGoal): Promise<SavingsGoal> {
  const transactions = await db.savings_transactions.where("goal_id").equals(goal.id).toArray();

  const currentAmountCents = sumCents(
    transactions.map((tx) => (tx.type === "deposit" ? tx.amount_cents : -tx.amount_cents)),
  );
  const status: SavingsGoalStatus =
    currentAmountCents >= goal.target_amount_cents && goal.status === "active"
      ? "completed"
      : goal.status;

  const patch: Partial<SavingsGoal> = {
    current_amount_cents: currentAmountCents,
    status,
    updated_at: nowIso(),
  };
  await db.savings_goals.update(goal.id, patch);

  return { ...goal, ...patch };
}

/** `SELECT id, current_amount, status` que o service devolve após depositar/sacar. */
function goalBalanceOut(goal: SavingsGoal): {
  id: string;
  current_amount: number;
  status: SavingsGoalStatus;
} {
  return {
    id: goal.id,
    current_amount: Number(fromCents(goal.current_amount_cents)),
    status: goal.status,
  };
}

// ── goals ─────────────────────────────────────────────────────────────────────

export async function listGoals(
  db: FinanceDB,
  filters: { status?: SavingsGoalStatus } = {},
): Promise<MoneyOut<SavingsGoal>[]> {
  const { status } = parseInput(GoalQuerySchema, filters ?? {});
  const rows = status
    ? await db.savings_goals.where("status").equals(status).toArray()
    : await db.savings_goals.toArray();

  return rows
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
    .map(moneyOut);
}

export async function createGoal(db: FinanceDB, data: unknown): Promise<MoneyOut<SavingsGoal>> {
  const input = parseInput(CreateGoalSchema, data);
  const now = nowIso();

  const row: SavingsGoal = {
    id: newId(),
    name: input.name,
    description: input.description ?? null,
    icon: input.icon ?? null,
    color: input.color ?? null,
    target_amount_cents: toCents(input.target_amount),
    current_amount_cents: 0,
    target_date: input.target_date ?? null,
    status: "active",
    auto_contribution: input.auto_contribution ?? false,
    auto_amount_cents: input.auto_amount === undefined ? null : toCents(input.auto_amount),
    auto_frequency: input.auto_frequency ?? null,
    auto_next_date: null,
    created_at: now,
    updated_at: now,
  };

  await db.savings_goals.add(row);
  return moneyOut(row);
}

export async function getGoal(
  db: FinanceDB,
  id: string,
): Promise<MoneyOut<SavingsGoal> & { transactions: MoneyOut<SavingsTransaction>[] }> {
  const goal = await getOwned(db, id);
  const transactions = await db.savings_transactions.where("goal_id").equals(id).toArray();

  return {
    ...moneyOut(goal),
    transactions: transactions.sort(compareDatesDesc).map(moneyOut),
  };
}

export async function updateGoal(
  db: FinanceDB,
  id: string,
  data: unknown,
): Promise<MoneyOut<SavingsGoal>> {
  const goal = await getOwned(db, id);
  if (goal.status === "completed" || goal.status === "cancelled") {
    throw badRequest("Cannot edit a completed or cancelled goal");
  }

  const input = parseInput(UpdateGoalSchema, data);

  const patch: Partial<SavingsGoal> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.description !== undefined) patch.description = input.description;
  if (input.icon !== undefined) patch.icon = input.icon;
  if (input.color !== undefined) patch.color = input.color;
  if (input.target_amount !== undefined) {
    patch.target_amount_cents = toCents(input.target_amount);
  }
  if (input.target_date !== undefined) patch.target_date = input.target_date;
  if (input.auto_contribution !== undefined) {
    patch.auto_contribution = input.auto_contribution;
  }
  if (input.auto_amount !== undefined) patch.auto_amount_cents = toCents(input.auto_amount);
  if (input.auto_frequency !== undefined) patch.auto_frequency = input.auto_frequency;

  if (Object.keys(patch).length === 0) return moneyOut(goal);

  patch.updated_at = nowIso();
  await db.savings_goals.update(id, patch);
  return moneyOut({ ...goal, ...patch });
}

export async function deleteGoal(
  db: FinanceDB,
  id: string,
  confirmWithdrawal?: boolean,
): Promise<{ id: string; status: "cancelled" }> {
  const { confirm_withdrawal: confirm } = parseInput(DeleteGoalSchema, {
    confirm_withdrawal: confirmWithdrawal,
  });

  return db.transaction("rw", db.savings_goals, db.savings_transactions, async () => {
    const goal = await getOwned(db, id);
    if (goal.status === "completed" || goal.status === "cancelled") {
      throw badRequest("Goal is already closed");
    }
    // Re-checa o saldo DENTRO da tx (evita corrida com deposit/withdraw).
    if (goal.current_amount_cents > 0 && !confirm) {
      throw badRequest("Goal has balance. Send { confirm_withdrawal: true } to proceed");
    }

    if (goal.current_amount_cents > 0) {
      const withdrawal: SavingsTransaction = {
        id: newId(),
        goal_id: id,
        type: "withdrawal",
        amount_cents: goal.current_amount_cents,
        note: "Auto-withdrawal on cancellation",
        date: todayLocal(),
        is_automatic: false,
        to_usable: false,
        created_at: nowIso(),
      };
      await db.savings_transactions.add(withdrawal);
      await recalcGoal(db, goal);
    }

    await db.savings_goals.update(id, { status: "cancelled", updated_at: nowIso() });
    return { id, status: "cancelled" as const };
  });
}

// ── movimentações ─────────────────────────────────────────────────────────────

export async function deposit(
  db: FinanceDB,
  goalId: string,
  data: unknown,
): Promise<{
  transaction: MoneyOut<SavingsTransaction>;
  goal: { id: string; current_amount: number; status: SavingsGoalStatus };
}> {
  const input = parseInput(DepositSchema, data);
  const amountCents = toCents(input.amount);

  return db.transaction("rw", db.savings_goals, db.savings_transactions, async () => {
    const goal = await getOwned(db, goalId);
    if (goal.status !== "active") throw badRequest("Goal is not active");

    const transaction: SavingsTransaction = {
      id: newId(),
      goal_id: goalId,
      type: "deposit",
      amount_cents: amountCents,
      note: input.note ?? null,
      date: input.date ?? todayLocal(),
      is_automatic: input.is_automatic ?? false,
      to_usable: false,
      created_at: nowIso(),
    };
    await db.savings_transactions.add(transaction);

    const updated = await recalcGoal(db, goal);
    return { transaction: moneyOut(transaction), goal: goalBalanceOut(updated) };
  });
}

export async function withdraw(
  db: FinanceDB,
  goalId: string,
  data: unknown,
): Promise<{
  transaction: MoneyOut<SavingsTransaction>;
  goal: { id: string; current_amount: number; status: SavingsGoalStatus };
}> {
  const input = parseInput(WithdrawSchema, data);
  const amountCents = toCents(input.amount);

  return db.transaction("rw", db.savings_goals, db.savings_transactions, async () => {
    const goal = await getOwned(db, goalId);
    // Re-checa o saldo DENTRO da tx (fecha a janela check-then-insert).
    if (goal.current_amount_cents < amountCents) {
      throw badRequest(`Insufficient balance. Available: ${fromCents(goal.current_amount_cents)}`);
    }

    const transaction: SavingsTransaction = {
      id: newId(),
      goal_id: goalId,
      type: "withdrawal",
      amount_cents: amountCents,
      note: input.note ?? null,
      date: input.date ?? todayLocal(),
      is_automatic: false,
      to_usable: input.to_usable ?? false,
      created_at: nowIso(),
    };
    await db.savings_transactions.add(transaction);

    const updated = await recalcGoal(db, goal);
    return { transaction: moneyOut(transaction), goal: goalBalanceOut(updated) };
  });
}

export async function listTransactions(
  db: FinanceDB,
  goalId: string,
  page = 1,
  limit = 20,
  type?: SavingsTransactionType,
): Promise<{ rows: MoneyOut<SavingsTransaction>[]; total: number }> {
  const {
    page: safePage,
    limit: safeLimit,
    type: safeType,
  } = parseInput(TxQuerySchema, { page, limit, type });

  await getOwned(db, goalId);

  const all = await db.savings_transactions.where("goal_id").equals(goalId).toArray();
  const filtered = safeType ? all.filter((tx) => tx.type === safeType) : all;
  const offset = (safePage - 1) * safeLimit;

  return {
    rows: filtered
      .sort(compareDatesDesc)
      .slice(offset, offset + safeLimit)
      .map(moneyOut),
    total: filtered.length,
  };
}

/**
 * Repositório local das receitas e de suas categorias (porte de
 * api/src/services/income.service.js para o Dexie).
 *
 * Contrato: toda função recebe o banco (`db: FinanceDB`) como 1º argumento e os
 * demais argumentos do service original SEM `userId`; devolve o mesmo formato
 * que o service devolvia para o controller (mesmas chaves, mesma ordenação,
 * mesma paginação).
 *
 * Dinheiro: gravado em `amount_cents` inteiro; entra em reais (number ou string)
 * e sai em reais como `amount: number`.
 */
import { z } from "zod";
import { addMonthsClamp, addMonthsToYearMonth, todayLocal } from "../../domain/shared";
import type { FinanceDB } from "../db";
import type { Income, IncomeCategory, IncomeType, RecurrenceFrequency } from "../types";
import { fromCents, sumCents, toCents } from "../../domain/shared";
import { badRequest, notFound } from "./errors";

// ── validação (porte de api/src/validators/income.validators.js) ────────────

const INCOME_TYPES = [
  "salary",
  "freelance",
  "rental",
  "investment",
  "bonus",
  "other",
] as const satisfies readonly IncomeType[];
const FREQUENCIES = ["weekly", "monthly", "yearly"] as const satisfies readonly RecurrenceFrequency[];
const APPLY_SCOPES = ["this", "this_and_future", "all"] as const;

const dateString = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "date must be in YYYY-MM-DD format");

/** Valor em reais: number ou string (convertido com toCents no repositório). */
const amountInput = z.union([z.number(), z.string()]);

export const createIncomeSchema = z
  .object({
    category_id: z.string().min(1, "category_id inválido").optional(),
    type: z.enum(INCOME_TYPES),
    description: z.string().min(1),
    source: z.string().optional(),
    amount: amountInput,
    received_date: dateString.optional(),
    is_recurring: z.boolean().default(false),
    recurrence_frequency: z.enum(FREQUENCIES).optional(),
    is_received: z.boolean().default(false),
    expected_date: dateString.optional(),
    notes: z.string().optional(),
  })
  .refine((d) => !d.is_recurring || d.recurrence_frequency, {
    message: "recurrence_frequency is required when is_recurring is true",
  });

export const updateIncomeSchema = z
  .object({
    category_id: z.string().min(1, "category_id inválido").optional(),
    type: z.enum(INCOME_TYPES).optional(),
    description: z.string().min(1).optional(),
    source: z.string().optional(),
    amount: amountInput.optional(),
    received_date: dateString.optional(),
    is_recurring: z.boolean().optional(),
    recurrence_frequency: z.enum(FREQUENCIES).optional(),
    is_received: z.boolean().optional(),
    expected_date: dateString.optional(),
    notes: z.string().optional(),
    apply_to: z.enum(APPLY_SCOPES).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "At least one field must be provided" });

export const markReceivedSchema = z.object({
  received_date: dateString.optional(),
  amount: amountInput.optional(),
});

export const listIncomesQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  type: z.enum(INCOME_TYPES).optional(),
  isReceived: z.union([z.boolean(), z.enum(["true", "false"])]).optional(),
});

export const createCategorySchema = z.object({
  name: z.string().min(1),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  icon: z.string().optional(),
});

export const updateCategorySchema = createCategorySchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, { message: "At least one field must be provided" });

export type CreateIncomeInput = z.infer<typeof createIncomeSchema>;
export type UpdateIncomeInput = z.infer<typeof updateIncomeSchema>;
export type MarkReceivedInput = z.infer<typeof markReceivedSchema>;
export type ListIncomesQuery = z.input<typeof listIncomesQuerySchema>;
export type CreateIncomeCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateIncomeCategoryInput = z.infer<typeof updateCategorySchema>;

function parse<S extends z.ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw badRequest(
      "Validation error",
      result.error.issues.map((issue) => ({
        field: issue.path.join(".") || "body",
        message: issue.message,
        code: issue.code,
      })),
    );
  }
  return result.data;
}

// ── dinheiro ────────────────────────────────────────────────────────────────

/** Converte reais (number|string) em centavos inteiros, exigindo valor > 0. */
function toCentsOrThrow(value: number | string, label = "amount"): number {
  let cents: number;
  try {
    cents = toCents(value);
  } catch {
    throw badRequest(`${label} must be a valid amount`);
  }
  if (cents <= 0) throw badRequest(`${label} must be greater than zero`);
  return cents;
}

const reais = (cents: number) => Number(fromCents(cents));

// ── formato de saída (mesmas chaves da API, `amount` em reais) ──────────────

export type IncomeResponse = Omit<Income, "amount_cents"> & { amount: number };

export type IncomeListRow = IncomeResponse & {
  category_name: string | null;
  category_color: string | null;
  category_icon: string | null;
};

export type IncomeDetailResponse = IncomeResponse & {
  category: { name: string | null; color: string | null; icon: string | null } | null;
};

export type IncomeForecastRow = IncomeResponse & { category_name: string | null };

export type IncomeCategoryResponse = IncomeCategory;

export interface IncomeSummary {
  total_received: number;
  total_expected: number;
  by_type: { type: string; total: number; percentage: number | null }[];
  by_category: { category: string; color: string | null; total: number; percentage: number | null }[];
  monthly_trend: { month: string; total: number }[];
  yoy_growth: number | null;
}

function toApi(income: Income): IncomeResponse {
  const { amount_cents, ...rest } = income;
  return { ...rest, amount: reais(amount_cents) };
}

// ── helpers de data/filtro ──────────────────────────────────────────────────

/** Data de referência: `COALESCE(received_date, expected_date)` do service. */
const refDate = (income: Income): string => income.received_date ?? income.expected_date ?? "";

/** Referência de "esta e as próximas": `COALESCE(expected_date, received_date)` do service. */
const scopeDate = (income: Income): string => income.expected_date ?? income.received_date ?? "";

const monthOf = (date: string | null | undefined): string => (date ?? "").slice(0, 7);

const byName = (a: string, b: string) => a.localeCompare(b, "pt-BR");

/** Percentual arredondado em 2 casas (NULLIF → null quando o total é 0). */
const percent = (part: number, total: number): number | null =>
  total > 0 ? Number(((100 * part) / total).toFixed(2)) : null;

/** Espelha a FK `incomes.category_id REFERENCES income_categories(id)`. */
async function assertCategoryExists(db: FinanceDB, categoryId: string): Promise<void> {
  const cat = await db.income_categories.get(categoryId);
  if (!cat) throw badRequest("Related record not found", { field: "category_id" });
}

async function getOwned(db: FinanceDB, id: string): Promise<Income> {
  const income = await db.incomes.get(id);
  if (!income) throw notFound("Income");
  return income;
}

// ── list ────────────────────────────────────────────────────────────────────

export async function listIncomes(
  db: FinanceDB,
  params: ListIncomesQuery = {},
): Promise<IncomeListRow[]> {
  const input = parse(listIncomesQuerySchema, params);
  const isReceived =
    typeof input.isReceived === "string" ? input.isReceived === "true" : input.isReceived;

  const [incomes, categories] = await Promise.all([
    db.incomes.toArray(),
    db.income_categories.toArray(),
  ]);
  const catById = new Map(categories.map((c) => [c.id, c]));

  const rows = incomes
    .filter((i) => (input.month ? monthOf(refDate(i)) === input.month : true))
    .filter((i) => (input.type ? i.type === input.type : true))
    .filter((i) => (isReceived !== undefined ? i.is_received === isReceived : true))
    .sort((a, b) => byName(refDate(b), refDate(a)));

  return rows.map((income) => {
    const cat = income.category_id ? catById.get(income.category_id) : undefined;
    return {
      ...toApi(income),
      category_name: cat?.name ?? null,
      category_color: cat?.color ?? null,
      category_icon: cat?.icon ?? null,
    };
  });
}

// ── create (com geração de recorrências) ────────────────────────────────────

export async function createIncome(
  db: FinanceDB,
  data: unknown,
): Promise<IncomeResponse | { recurrence_group_id: string; incomes: IncomeResponse[] }> {
  const input = parse(createIncomeSchema, data);
  if (input.category_id) await assertCategoryExists(db, input.category_id);

  const amount_cents = toCentsOrThrow(input.amount);
  const created_at = new Date().toISOString();
  const recurrence_group_id = input.is_recurring ? crypto.randomUUID() : null;
  const baseDate = input.received_date ?? input.expected_date ?? todayLocal();

  const first: Income = {
    id: crypto.randomUUID(),
    category_id: input.category_id ?? null,
    type: input.type,
    description: input.description,
    source: input.source ?? null,
    amount_cents,
    received_date: baseDate,
    is_recurring: input.is_recurring,
    recurrence_frequency: input.recurrence_frequency ?? null,
    recurrence_group_id,
    expected_date: input.expected_date ?? null,
    is_received: input.is_received,
    notes: input.notes ?? null,
    created_at,
  };

  const rows: Income[] = [first];

  // Gera 12 meses futuros se recorrente (mesma regra do service).
  if (input.is_recurring && input.expected_date) {
    for (let m = 1; m <= 12; m++) {
      const futureDate = addMonthsClamp(input.expected_date, m);
      rows.push({
        ...first,
        id: crypto.randomUUID(),
        received_date: futureDate,
        expected_date: futureDate,
        is_received: false,
      });
    }
  }

  await db.transaction("rw", db.incomes, async () => {
    await db.incomes.bulkAdd(rows);
  });

  if (input.is_recurring) {
    return { recurrence_group_id: recurrence_group_id as string, incomes: rows.map(toApi) };
  }
  return toApi(first);
}

// ── getById ─────────────────────────────────────────────────────────────────

export async function getIncome(db: FinanceDB, id: string): Promise<IncomeDetailResponse> {
  const income = await getOwned(db, id);
  const cat = income.category_id ? await db.income_categories.get(income.category_id) : undefined;
  return {
    ...toApi(income),
    category: cat ? { name: cat.name, color: cat.color, icon: cat.icon } : null,
  };
}

// ── update ──────────────────────────────────────────────────────────────────

export async function updateIncome(
  db: FinanceDB,
  id: string,
  data: unknown,
): Promise<IncomeResponse | IncomeResponse[]> {
  const input = parse(updateIncomeSchema, data);
  const income = await getOwned(db, id);
  if (input.category_id !== undefined) await assertCategoryExists(db, input.category_id);

  const patch: Partial<Income> = {};
  if (input.category_id !== undefined) patch.category_id = input.category_id;
  if (input.type !== undefined) patch.type = input.type;
  if (input.description !== undefined) patch.description = input.description;
  if (input.source !== undefined) patch.source = input.source;
  if (input.amount !== undefined) patch.amount_cents = toCentsOrThrow(input.amount);
  if (input.received_date !== undefined) patch.received_date = input.received_date;
  if (input.is_recurring !== undefined) patch.is_recurring = input.is_recurring;
  if (input.recurrence_frequency !== undefined) {
    patch.recurrence_frequency = input.recurrence_frequency;
  }
  if (input.is_received !== undefined) patch.is_received = input.is_received;
  if (input.expected_date !== undefined) patch.expected_date = input.expected_date;
  if (input.notes !== undefined) patch.notes = input.notes;

  if (Object.keys(patch).length === 0) return toApi(income);

  const scope = input.apply_to ?? "this";
  const group = income.recurrence_group_id;
  let targets: Income[];

  if (scope === "this" || !group) {
    targets = [income];
  } else {
    const ref = scopeDate(income);
    targets = (await db.incomes.toArray()).filter((i) => {
      if (i.recurrence_group_id !== group) return false;
      return scope === "this_and_future" ? scopeDate(i) >= ref : true;
    });
  }

  const updated = targets.map((i) => ({ ...i, ...patch }));

  await db.transaction("rw", db.incomes, async () => {
    for (const row of updated) await db.incomes.put(row);
  });

  return scope === "this" ? toApi(updated[0]) : updated.map(toApi);
}

// ── delete ──────────────────────────────────────────────────────────────────

export async function deleteIncome(
  db: FinanceDB,
  id: string,
  scope: (typeof APPLY_SCOPES)[number] = "this",
): Promise<void> {
  const income = await getOwned(db, id);
  const group = income.recurrence_group_id;

  await db.transaction("rw", db.incomes, async () => {
    if (scope === "this" || !group) {
      await db.incomes.delete(id);
      return;
    }
    const ref = scopeDate(income);
    const all = await db.incomes.toArray();
    const ids = all
      .filter((i) => i.recurrence_group_id === group)
      .filter((i) => (scope === "this_and_future" ? scopeDate(i) >= ref : true))
      .map((i) => i.id);
    await db.incomes.bulkDelete(ids);
  });
}

// ── markReceived ────────────────────────────────────────────────────────────

export async function markReceived(
  db: FinanceDB,
  id: string,
  data: unknown = {},
): Promise<IncomeResponse> {
  const input = parse(markReceivedSchema, data);
  const income = await getOwned(db, id);

  const patch: Partial<Income> = { is_received: true };
  if (input.received_date) patch.received_date = input.received_date;
  if (input.amount !== undefined) patch.amount_cents = toCentsOrThrow(input.amount);

  await db.incomes.update(id, patch);
  return toApi({ ...income, ...patch });
}

// ── categorias de receita ───────────────────────────────────────────────────

export async function listCategories(db: FinanceDB): Promise<IncomeCategoryResponse[]> {
  const rows = await db.income_categories.toArray();
  return rows.sort(
    (a, b) => Number(b.is_default) - Number(a.is_default) || byName(a.name, b.name),
  );
}

export async function createCategory(
  db: FinanceDB,
  data: unknown,
): Promise<IncomeCategoryResponse> {
  const input = parse(createCategorySchema, data);

  const category: IncomeCategory = {
    id: crypto.randomUUID(),
    name: input.name,
    color: input.color ?? null,
    icon: input.icon ?? null,
    is_default: false,
    created_at: new Date().toISOString(),
  };

  await db.income_categories.add(category);
  return category;
}

export async function updateCategory(
  db: FinanceDB,
  id: string,
  data: unknown,
): Promise<IncomeCategoryResponse> {
  const input = parse(updateCategorySchema, data);
  const cat = await db.income_categories.get(id);
  if (!cat) throw notFound("Category");
  if (cat.is_default) throw badRequest("Cannot edit a default category");

  const patch: Partial<IncomeCategory> = {};
  // O service usa checagem "truthy" aqui (if (data.name) ...).
  if (input.name) patch.name = input.name;
  if (input.color) patch.color = input.color;
  if (input.icon) patch.icon = input.icon;
  if (Object.keys(patch).length === 0) return cat;

  await db.income_categories.update(id, patch);
  return { ...cat, ...patch };
}

export async function deleteCategory(db: FinanceDB, id: string): Promise<void> {
  const cat = await db.income_categories.get(id);
  if (!cat) throw notFound("Category");
  if (cat.is_default) throw badRequest("Cannot delete a default category");

  await db.transaction("rw", db.income_categories, db.incomes, async () => {
    await db.incomes.where("category_id").equals(id).modify({ category_id: null });
    await db.income_categories.delete(id);
  });
}

// ── summary ─────────────────────────────────────────────────────────────────

export async function summaryIncomes(db: FinanceDB, month?: string): Promise<IncomeSummary> {
  const targetMonth = month ?? todayLocal().slice(0, 7);

  const [incomes, categories] = await Promise.all([
    db.incomes.toArray(),
    db.income_categories.toArray(),
  ]);

  const inMonth = incomes.filter((i) => monthOf(refDate(i)) === targetMonth);
  const receivedInMonth = incomes.filter(
    (i) => i.is_received && monthOf(i.received_date) === targetMonth,
  );

  const totalReceivedCents = sumCents(
    inMonth.filter((i) => i.is_received).map((i) => i.amount_cents),
  );
  const totalExpectedCents = sumCents(
    inMonth.filter((i) => !i.is_received).map((i) => i.amount_cents),
  );

  // ── by_type ──
  const typeCents = new Map<string, number>();
  for (const i of receivedInMonth) {
    typeCents.set(i.type, (typeCents.get(i.type) ?? 0) + i.amount_cents);
  }
  const typeTotal = sumCents([...typeCents.values()]);
  const by_type = [...typeCents.entries()]
    .map(([type, cents]) => ({
      type,
      total: reais(cents),
      percentage: percent(cents, typeTotal),
    }))
    .sort((a, b) => b.total - a.total || byName(a.type, b.type));

  // ── by_category ──
  const catById = new Map(categories.map((c) => [c.id, c]));
  const grouped = new Map<string, { category: string; color: string | null; cents: number }>();
  for (const i of receivedInMonth) {
    const cat = i.category_id ? catById.get(i.category_id) : undefined;
    const category = cat?.name ?? "Sem categoria";
    const color = cat?.color ?? null;
    const key = `${category}\u0000${color ?? ""}`;
    const entry = grouped.get(key) ?? { category, color, cents: 0 };
    entry.cents += i.amount_cents;
    grouped.set(key, entry);
  }
  const categoryTotal = sumCents([...grouped.values()].map((g) => g.cents));
  const by_category = [...grouped.values()]
    .map((g) => ({
      category: g.category,
      color: g.color,
      total: reais(g.cents),
      percentage: percent(g.cents, categoryTotal),
    }))
    .sort((a, b) => b.total - a.total || byName(a.category, b.category));

  // ── monthly_trend (recebidas nos últimos 12 meses) ──
  const since = addMonthsClamp(todayLocal(), -12);
  const trendCents = new Map<string, number>();
  for (const i of incomes) {
    if (!i.is_received) continue;
    const date = i.received_date;
    if (!date || date < since) continue;
    const key = monthOf(date);
    trendCents.set(key, (trendCents.get(key) ?? 0) + i.amount_cents);
  }
  const monthly_trend = [...trendCents.entries()]
    .map(([key, cents]) => ({ month: key, total: reais(cents) }))
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));

  // ── yoy_growth (mesmo mês do ano anterior) ──
  const prevMonth = addMonthsToYearMonth(targetMonth, -12);
  const prevCents = sumCents(
    incomes
      .filter((i) => i.is_received && monthOf(i.received_date) === prevMonth)
      .map((i) => i.amount_cents),
  );
  const currentCents = sumCents(receivedInMonth.map((i) => i.amount_cents));
  const yoy_growth =
    prevCents > 0
      ? Number((((currentCents - prevCents) / prevCents) * 100).toFixed(2))
      : null;

  return {
    total_received: reais(totalReceivedCents),
    total_expected: reais(totalExpectedCents),
    by_type,
    by_category,
    monthly_trend,
    yoy_growth,
  };
}

// ── forecast ────────────────────────────────────────────────────────────────

export async function forecastIncomes(
  db: FinanceDB,
  limit = 10,
): Promise<IncomeForecastRow[]> {
  const today = todayLocal();
  const [incomes, categories] = await Promise.all([
    db.incomes.toArray(),
    db.income_categories.toArray(),
  ]);
  const catById = new Map(categories.map((c) => [c.id, c]));

  return incomes
    .filter((i) => !i.is_received && !!i.expected_date && i.expected_date >= today)
    .sort((a, b) => {
      const da = a.expected_date ?? "";
      const db2 = b.expected_date ?? "";
      if (da !== db2) return da < db2 ? -1 : 1;
      return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
    })
    .slice(0, limit)
    .map((income) => {
      const cat = income.category_id ? catById.get(income.category_id) : undefined;
      return { ...toApi(income), category_name: cat?.name ?? null };
    });
}

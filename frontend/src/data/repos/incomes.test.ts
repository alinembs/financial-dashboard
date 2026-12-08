import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { addDays, addMonthsClamp, addMonthsToYearMonth, todayLocal } from "../../domain/shared";
import { createDb, type FinanceDB } from "../db";
import type { Income, IncomeCategory } from "../types";
import {
  createCategory,
  createIncome,
  deleteCategory,
  deleteIncome,
  forecastIncomes,
  getIncome,
  listCategories,
  listIncomes,
  markReceived,
  summaryIncomes,
  updateCategory,
  updateIncome,
  type IncomeResponse,
} from "./incomes";

const uid = () => crypto.randomUUID();
const opened: FinanceDB[] = [];

function newDb(): FinanceDB {
  const db = createDb(`financial-dashboard-incomes-test-${uid()}`);
  opened.push(db);
  return db;
}

afterEach(async () => {
  while (opened.length > 0) {
    const db = opened.pop()!;
    await db.delete();
  }
});

const TODAY = todayLocal();
const MONTH = TODAY.slice(0, 7);

function income(overrides: Partial<Income> = {}): Income {
  return {
    id: uid(),
    category_id: null,
    type: "salary",
    description: "Salário",
    source: null,
    amount_cents: 100000,
    received_date: "2026-01-05",
    is_recurring: false,
    recurrence_frequency: null,
    recurrence_group_id: null,
    expected_date: null,
    is_received: true,
    notes: null,
    created_at: "2026-01-05T00:00:00.000Z",
    ...overrides,
  };
}

function incomeCategory(overrides: Partial<IncomeCategory> = {}): IncomeCategory {
  return {
    id: uid(),
    name: "Salário",
    color: "#AABBCC",
    icon: "wallet",
    is_default: false,
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const AMOUNT_KEYS = [
  "id",
  "category_id",
  "type",
  "description",
  "source",
  "amount",
  "received_date",
  "is_recurring",
  "recurrence_frequency",
  "recurrence_group_id",
  "expected_date",
  "is_received",
  "notes",
  "created_at",
];

// ── list ────────────────────────────────────────────────────────────────────

describe("listIncomes", () => {
  it("filtra por mês (COALESCE), tipo e isReceived e ordena por data desc", async () => {
    const db = newDb();
    const cat = incomeCategory();
    const march = income({
      description: "Março",
      category_id: cat.id,
      received_date: "2026-03-10",
      amount_cents: 10050,
    });
    const marchUnreceived = income({
      description: "Março previsto",
      received_date: "2026-03-20",
      expected_date: "2026-03-20",
      is_received: false,
      type: "freelance",
    });
    const april = income({ description: "Abril", received_date: "2026-04-01" });
    await db.income_categories.add(cat);
    await db.incomes.bulkAdd([march, marchUnreceived, april]);

    const rows = await listIncomes(db, { month: "2026-03" });

    expect(rows.map((r) => r.description)).toEqual(["Março previsto", "Março"]);
    expect(rows[1]).toMatchObject({
      category_name: "Salário",
      category_color: "#AABBCC",
      category_icon: "wallet",
      amount: 100.5,
    });
    expect("amount_cents" in rows[1]).toBe(false);
    expect(rows[1].amount).toBeTypeOf("number");
    expect(Object.keys(rows[1]).sort()).toEqual([...AMOUNT_KEYS, "category_name", "category_color", "category_icon"].sort());

    const freelances = await listIncomes(db, { type: "freelance" });
    expect(freelances.map((r) => r.id)).toEqual([marchUnreceived.id]);

    const expected = await listIncomes(db, { isReceived: "false" });
    expect(expected.map((r) => r.id)).toEqual([marchUnreceived.id]);

    const receivedBool = await listIncomes(db, { isReceived: true });
    expect(receivedBool.map((r) => r.id).sort()).toEqual([march.id, april.id].sort());
  });

  it("sem filtros devolve tudo, com categoria nula quando não há join", async () => {
    const db = newDb();
    await db.incomes.add(income());
    const [row] = await listIncomes(db);
    expect(row.category_name).toBeNull();
    expect(row.category_color).toBeNull();
    expect(row.category_icon).toBeNull();
  });
});

// ── create ──────────────────────────────────────────────────────────────────

describe("createIncome", () => {
  it("grava em centavos e devolve amount em reais number", async () => {
    const db = newDb();

    const created = (await createIncome(db, {
      type: "freelance",
      description: "Projeto",
      amount: "1234.56",
      received_date: "2026-02-01",
      is_received: true,
    })) as IncomeResponse;

    expect(created).toMatchObject({
      type: "freelance",
      description: "Projeto",
      amount: 1234.56,
      source: null,
      notes: null,
      recurrence_group_id: null,
      is_received: true,
    });
    expect("amount_cents" in created).toBe(false);
    const stored = await db.incomes.get(created.id);
    expect(stored!.amount_cents).toBe(123456);
    expect(Number.isInteger(stored!.amount_cents)).toBe(true);
  });

  it("aceita amount number e soma exata em centavos (0.1 + 0.2)", async () => {
    const db = newDb();
    const a = (await createIncome(db, {
      type: "salary",
      description: "A",
      amount: 0.1,
      received_date: "2026-02-01",
      is_received: true,
    })) as IncomeResponse;
    const b = (await createIncome(db, {
      type: "salary",
      description: "B",
      amount: 0.2,
      received_date: "2026-02-01",
      is_received: true,
    })) as IncomeResponse;
    expect((await db.incomes.get(a.id))!.amount_cents).toBe(10);
    expect((await db.incomes.get(b.id))!.amount_cents).toBe(20);
  });

  it("gera 12 ocorrências futuras quando recorrente", async () => {
    const db = newDb();

    const result = await createIncome(db, {
      type: "salary",
      description: "Salário",
      amount: 5000,
      expected_date: "2026-01-31",
      is_recurring: true,
      recurrence_frequency: "monthly",
    });

    expect(result).toHaveProperty("recurrence_group_id");
    const { recurrence_group_id, incomes } = result as {
      recurrence_group_id: string;
      incomes: IncomeResponse[];
    };
    expect(recurrence_group_id).toBeTypeOf("string");
    expect(incomes).toHaveLength(13);
    expect(incomes[0].amount).toBe(5000);
    expect(incomes[1].expected_date).toBe("2026-02-28");
    expect(incomes[1].amount).toBe(5000);
    expect(incomes[1].is_received).toBe(false);
    expect(incomes.every((i) => i.recurrence_group_id === recurrence_group_id)).toBe(true);
    expect(await db.incomes.count()).toBe(13);
  });

  it("rejeita valor inválido, recorrência sem frequência e categoria inexistente", async () => {
    const db = newDb();
    const base = {
      type: "salary" as const,
      description: "Salário",
      received_date: "2026-02-01",
    };

    await expect(createIncome(db, { ...base, amount: 0 })).rejects.toMatchObject({ status: 400 });
    await expect(createIncome(db, { ...base, amount: "abc" })).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      createIncome(db, { ...base, amount: 10, is_recurring: true }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      createIncome(db, { ...base, amount: 10, category_id: uid() }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await db.incomes.count()).toBe(0);
  });
});

// ── get ─────────────────────────────────────────────────────────────────────

describe("getIncome", () => {
  it("devolve a receita com category {name,color,icon}", async () => {
    const db = newDb();
    const cat = incomeCategory();
    const row = income({ category_id: cat.id, amount_cents: 12345 });
    await db.income_categories.add(cat);
    await db.incomes.add(row);

    const found = await getIncome(db, row.id);

    expect(found.amount).toBe(123.45);
    expect(found.category).toEqual({ name: "Salário", color: "#AABBCC", icon: "wallet" });
  });

  it("404 quando não existe e category null sem categoria", async () => {
    const db = newDb();
    const row = income();
    await db.incomes.add(row);

    expect((await getIncome(db, row.id)).category).toBeNull();
    await expect(getIncome(db, uid())).rejects.toMatchObject({ status: 404 });
  });
});

// ── update ──────────────────────────────────────────────────────────────────

describe("updateIncome", () => {
  it("scope 'this' devolve objeto e atualiza o valor em centavos", async () => {
    const db = newDb();
    const row = income();
    await db.incomes.add(row);

    const updated = await updateIncome(db, row.id, { amount: "77.77", description: "Novo" });

    expect(Array.isArray(updated)).toBe(false);
    expect(updated).toMatchObject({ description: "Novo", amount: 77.77 });
    expect((await db.incomes.get(row.id))!.amount_cents).toBe(7777);
  });

  it("scope 'all' devolve array com todo o grupo", async () => {
    const db = newDb();
    const group = uid();
    const rows = [
      income({ recurrence_group_id: group, expected_date: "2026-01-05" }),
      income({ recurrence_group_id: group, expected_date: "2026-02-05" }),
      income({ recurrence_group_id: group, expected_date: "2026-03-05" }),
      income({ expected_date: "2026-03-05" }),
    ];
    await db.incomes.bulkAdd(rows);

    const updated = await updateIncome(db, rows[0].id, { notes: "ajustado", apply_to: "all" });

    expect(Array.isArray(updated)).toBe(true);
    const list = updated as IncomeResponse[];
    expect(list.map((r) => r.id).sort()).toEqual([rows[0].id, rows[1].id, rows[2].id].sort());
    expect(list.every((r) => r.notes === "ajustado")).toBe(true);
    expect((await db.incomes.get(rows[3].id))!.notes).toBeNull();
  });

  it("scope 'this_and_future' atinge apenas a ocorrência e as futuras", async () => {
    const db = newDb();
    const group = uid();
    const past = income({
      recurrence_group_id: group,
      received_date: "2026-01-05",
      expected_date: "2026-01-05",
    });
    const current = income({
      recurrence_group_id: group,
      received_date: "2026-02-05",
      expected_date: "2026-02-05",
    });
    const future = income({
      recurrence_group_id: group,
      received_date: "2026-03-05",
      expected_date: "2026-03-05",
    });
    await db.incomes.bulkAdd([past, current, future]);

    const updated = (await updateIncome(db, current.id, {
      amount: 10,
      apply_to: "this_and_future",
    })) as IncomeResponse[];

    expect(updated.map((r) => r.id).sort()).toEqual([current.id, future.id].sort());
    expect((await db.incomes.get(past.id))!.amount_cents).toBe(100000);
    expect((await db.incomes.get(future.id))!.amount_cents).toBe(1000);
  });

  it("404 quando não existe", async () => {
    const db = newDb();
    await expect(updateIncome(db, uid(), { amount: 10 })).rejects.toMatchObject({ status: 404 });
  });
});

// ── delete ──────────────────────────────────────────────────────────────────

describe("deleteIncome", () => {
  async function seedGroup(db: FinanceDB) {
    const group = uid();
    const past = income({
      recurrence_group_id: group,
      received_date: "2026-01-05",
      expected_date: "2026-01-05",
    });
    const current = income({
      recurrence_group_id: group,
      received_date: "2026-02-05",
      expected_date: "2026-02-05",
    });
    const future = income({
      recurrence_group_id: group,
      received_date: "2026-03-05",
      expected_date: "2026-03-05",
    });
    const lonely = income({ expected_date: "2026-03-05" });
    await db.incomes.bulkAdd([past, current, future, lonely]);
    return { past, current, future, lonely, group };
  }

  it("scope this remove só a ocorrência", async () => {
    const db = newDb();
    const { current } = await seedGroup(db);
    await deleteIncome(db, current.id);
    expect(await db.incomes.get(current.id)).toBeUndefined();
    expect(await db.incomes.count()).toBe(3);
  });

  it("scope this_and_future remove a ocorrência e as futuras", async () => {
    const db = newDb();
    const { past, current, future } = await seedGroup(db);
    await deleteIncome(db, current.id, "this_and_future");
    expect(await db.incomes.get(current.id)).toBeUndefined();
    expect(await db.incomes.get(future.id)).toBeUndefined();
    expect(await db.incomes.get(past.id)).toBeDefined();
  });

  it("scope all remove o grupo inteiro e 404 quando não existe", async () => {
    const db = newDb();
    const { past, current, future, lonely } = await seedGroup(db);
    await deleteIncome(db, current.id, "all");
    expect(await db.incomes.get(past.id)).toBeUndefined();
    expect(await db.incomes.get(current.id)).toBeUndefined();
    expect(await db.incomes.get(future.id)).toBeUndefined();
    expect(await db.incomes.get(lonely.id)).toBeDefined();
    await expect(deleteIncome(db, uid())).rejects.toMatchObject({ status: 404 });
  });
});

// ── markReceived ────────────────────────────────────────────────────────────

describe("markReceived", () => {
  it("marca como recebida e aplica received_date/amount quando enviados", async () => {
    const db = newDb();
    const row = income({ is_received: false, received_date: "2026-01-05" });
    await db.incomes.add(row);

    const updated = await markReceived(db, row.id, { received_date: "2026-01-20", amount: 150 });

    expect(updated).toMatchObject({ is_received: true, received_date: "2026-01-20", amount: 150 });
    expect((await db.incomes.get(row.id))!.amount_cents).toBe(15000);
  });

  it("sem corpo só marca is_received", async () => {
    const db = newDb();
    const row = income({ is_received: false });
    await db.incomes.add(row);

    const updated = await markReceived(db, row.id);

    expect(updated.is_received).toBe(true);
    expect(updated.amount).toBe(1000);
  });

  it("404 quando não existe", async () => {
    const db = newDb();
    await expect(markReceived(db, uid())).rejects.toMatchObject({ status: 404 });
  });
});

// ── categorias de receita ───────────────────────────────────────────────────

describe("categorias de receita", () => {
  it("lista com padrão primeiro e nome em ordem", async () => {
    const db = newDb();
    await db.income_categories.bulkAdd([
      incomeCategory({ name: "Bônus" }),
      incomeCategory({ name: "Aluguel", is_default: true }),
      incomeCategory({ name: "Aposentadoria" }),
    ]);

    const rows = await listCategories(db);

    expect(rows.map((r) => r.name)).toEqual(["Aluguel", "Aposentadoria", "Bônus"]);
    expect(Object.keys(rows[0]).sort()).toEqual(
      ["id", "name", "color", "icon", "is_default", "created_at"].sort(),
    );
  });

  it("createCategory cria com is_default false", async () => {
    const db = newDb();
    const created = await createCategory(db, { name: "Investimentos", color: "#00FF00" });
    expect(created).toMatchObject({ name: "Investimentos", is_default: false, icon: null });
    expect(await db.income_categories.count()).toBe(1);
  });

  it("updateCategory atualiza, 404 se não existir e 400 em categoria padrão", async () => {
    const db = newDb();
    const cat = incomeCategory({ icon: "wallet" });
    const def = incomeCategory({ is_default: true });
    await db.income_categories.bulkAdd([cat, def]);

    const updated = await updateCategory(db, cat.id, { name: "Salário CLT" });
    expect(updated).toMatchObject({ name: "Salário CLT", icon: "wallet", color: "#AABBCC" });

    await expect(updateCategory(db, uid(), { name: "X" })).rejects.toMatchObject({ status: 404 });
    await expect(updateCategory(db, def.id, { name: "X" })).rejects.toMatchObject({
      status: 400,
      message: "Cannot edit a default category",
    });
  });

  it("deleteCategory limpa incomes e recusa categoria padrão", async () => {
    const db = newDb();
    const cat = incomeCategory();
    const def = incomeCategory({ is_default: true });
    const row = income({ category_id: cat.id });
    await db.income_categories.bulkAdd([cat, def]);
    await db.incomes.add(row);

    await expect(deleteCategory(db, def.id)).rejects.toMatchObject({
      status: 400,
      message: "Cannot delete a default category",
    });
    await expect(deleteCategory(db, uid())).rejects.toMatchObject({ status: 404 });

    await deleteCategory(db, cat.id);

    expect(await db.income_categories.get(cat.id)).toBeUndefined();
    expect((await db.incomes.get(row.id))!.category_id).toBeNull();
  });
});

// ── summary ─────────────────────────────────────────────────────────────────

describe("summaryIncomes", () => {
  it("soma centavos de forma exata (0.1 + 0.2 = 0.3) e monta by_type/by_category", async () => {
    const db = newDb();
    const cat = incomeCategory({ name: "Salário", color: "#111111" });
    await db.income_categories.add(cat);
    await db.incomes.bulkAdd([
      income({
        category_id: cat.id,
        type: "salary",
        amount_cents: 10,
        received_date: TODAY,
        is_received: true,
      }),
      income({
        type: "freelance",
        amount_cents: 20,
        received_date: TODAY,
        is_received: true,
      }),
      income({
        type: "freelance",
        amount_cents: 40,
        received_date: TODAY,
        expected_date: TODAY,
        is_received: false,
      }),
    ]);

    const summary = await summaryIncomes(db, MONTH);

    expect(summary.total_received).toBe(0.3);
    expect(summary.total_expected).toBe(0.4);
    expect(summary.total_received).toBeTypeOf("number");

    expect(summary.by_type).toEqual([
      { type: "freelance", total: 0.2, percentage: 66.67 },
      { type: "salary", total: 0.1, percentage: 33.33 },
    ]);

    expect(summary.by_category).toEqual([
      { category: "Sem categoria", color: null, total: 0.2, percentage: 66.67 },
      { category: "Salário", color: "#111111", total: 0.1, percentage: 33.33 },
    ]);

    expect(summary.monthly_trend).toContainEqual({ month: MONTH, total: 0.3 });
    expect(summary.yoy_growth).toBeNull();
  });

  it("calcula yoy_growth pelo mesmo mês do ano anterior", async () => {
    const db = newDb();
    const prevMonth = addMonthsToYearMonth(MONTH, -12);
    await db.incomes.bulkAdd([
      income({ amount_cents: 30, received_date: TODAY, is_received: true }),
      income({ amount_cents: 20, received_date: `${prevMonth}-15`, is_received: true }),
    ]);

    const summary = await summaryIncomes(db, MONTH);

    expect(summary.yoy_growth).toBe(50);
  });

  it("ignora meses fora da janela de 12 meses no trend e usa o mês atual por padrão", async () => {
    const db = newDb();
    await db.incomes.bulkAdd([
      income({ amount_cents: 100, received_date: TODAY, is_received: true }),
      income({ amount_cents: 999, received_date: addMonthsClamp(TODAY, -24), is_received: true }),
    ]);

    const summary = await summaryIncomes(db);

    expect(summary.monthly_trend.map((t) => t.month)).toEqual([MONTH]);
    expect(summary.monthly_trend[0].total).toBe(1);
  });
});

// ── forecast ────────────────────────────────────────────────────────────────

describe("forecastIncomes", () => {
  it("traz apenas previstas futuras, em ordem, com category_name e limite", async () => {
    const db = newDb();
    const cat = incomeCategory();
    await db.income_categories.add(cat);
    const soon = income({
      category_id: cat.id,
      description: "Amanhã",
      is_received: false,
      received_date: addDays(TODAY, 1),
      expected_date: addDays(TODAY, 1),
    });
    const later = income({
      description: "Semana que vem",
      is_received: false,
      received_date: addDays(TODAY, 7),
      expected_date: addDays(TODAY, 7),
    });
    const past = income({
      description: "Ontem",
      is_received: false,
      received_date: addDays(TODAY, -1),
      expected_date: addDays(TODAY, -1),
    });
    const received = income({
      description: "Já recebida",
      is_received: true,
      received_date: addDays(TODAY, 2),
      expected_date: addDays(TODAY, 2),
    });
    await db.incomes.bulkAdd([later, soon, past, received]);

    const all = await forecastIncomes(db);
    expect(all.map((r) => r.description)).toEqual(["Amanhã", "Semana que vem"]);
    expect(all[0].category_name).toBe("Salário");
    expect(all[0].amount).toBeTypeOf("number");

    const limited = await forecastIncomes(db, 1);
    expect(limited.map((r) => r.description)).toEqual(["Amanhã"]);
  });
});

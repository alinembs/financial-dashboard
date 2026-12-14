import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb, type FinanceDB } from "../db";
import type { Income, LegalDebtor, SavingsGoal } from "../types";
import { getFinancialPeace, saveFinancialPeace } from "./financialPeace";

const TS = "2026-01-01T00:00:00.000Z";
const TODAY = "2026-06-15";
const uid = () => crypto.randomUUID();

const opened: FinanceDB[] = [];

function newDb(): FinanceDB {
  const db = createDb(`financial-dashboard-test-${uid()}`);
  opened.push(db);
  return db;
}

afterEach(async () => {
  vi.useRealTimers();
  while (opened.length > 0) {
    const db = opened.pop()!;
    await db.delete();
  }
});

function income(over: Partial<Income> = {}): Income {
  return {
    id: uid(),
    category_id: null,
    type: "salary",
    description: "Receita",
    source: null,
    amount_cents: 100000,
    received_date: "2026-05-05",
    is_recurring: false,
    recurrence_frequency: null,
    recurrence_group_id: null,
    expected_date: null,
    is_received: true,
    notes: null,
    created_at: TS,
    ...over,
  };
}

function legalDebtor(over: Partial<LegalDebtor> = {}): LegalDebtor {
  return {
    id: uid(),
    institution_name: "Banco",
    debt_type: "financing",
    contracted_amount_cents: 1200000,
    total_installments: 12,
    current_installment: 1,
    installment_amount_cents: 100000,
    outstanding_balance_cents: 1000000,
    due_day: 10,
    next_due_date: "2026-07-10",
    interest_rate: null,
    status: "active",
    notes: null,
    created_at: TS,
    updated_at: TS,
    ...over,
  };
}

function goal(over: Partial<SavingsGoal> = {}): SavingsGoal {
  return {
    id: uid(),
    name: "Meta",
    description: null,
    icon: null,
    color: null,
    target_amount_cents: 1000000,
    current_amount_cents: 250000,
    target_date: null,
    status: "active",
    auto_contribution: false,
    auto_amount_cents: null,
    auto_frequency: null,
    auto_next_date: null,
    created_at: TS,
    updated_at: TS,
    ...over,
  };
}

describe("getFinancialPeace — sugestões", () => {
  it("calcula a média com 3 meses completos e ignora mês atual, antigos e não recebidos", async () => {
    const db = newDb();
    await db.incomes.bulkAdd([
      income({ amount_cents: 300000, received_date: "2026-03-05" }),
      income({ amount_cents: 400000, received_date: "2026-04-05" }),
      income({ amount_cents: 500000, received_date: "2026-05-05" }),
      income({ amount_cents: 999999, received_date: "2026-06-05" }), // mês corrente
      income({ amount_cents: 888888, received_date: "2026-02-05" }), // anterior à janela
      income({ amount_cents: 777777, received_date: "2026-04-20", is_received: false }),
    ]);

    const view = await getFinancialPeace(db, TODAY);

    expect(view.sugestoes.receitaMensalCents).toBe(400000);
    expect(view.sugestoes.receitaMesesConsiderados).toEqual([
      "2026-03",
      "2026-04",
      "2026-05",
    ]);
    expect(view.efetivo.receitaMensalCents).toEqual({
      valorCents: 400000,
      origem: "sugerido",
    });
    expect(view.resultado?.recomendacoes.tetoGastosFixosCents).toBe(200000);
  });

  it("calcula a média com 2 meses (divide só pelos meses com receita recebida)", async () => {
    const db = newDb();
    await db.incomes.bulkAdd([
      income({ amount_cents: 310000, received_date: "2026-03-05" }),
      income({ amount_cents: 520000, received_date: "2026-05-05" }),
      income({ amount_cents: 999999, received_date: "2026-04-05", is_received: false }),
    ]);

    const view = await getFinancialPeace(db, TODAY);

    expect(view.sugestoes.receitaMensalCents).toBe(415000);
    expect(view.sugestoes.receitaMesesConsiderados).toEqual(["2026-03", "2026-05"]);
  });

  it("média com resto: 3 meses somando 100001 -> 33334", async () => {
    const db = newDb();
    await db.incomes.bulkAdd([
      income({ amount_cents: 33333, received_date: "2026-03-05" }),
      income({ amount_cents: 33333, received_date: "2026-04-05" }),
      income({ amount_cents: 33335, received_date: "2026-05-05" }),
    ]);

    const view = await getFinancialPeace(db, TODAY);

    expect(view.sugestoes.receitaMesesConsiderados).toEqual([
      "2026-03",
      "2026-04",
      "2026-05",
    ]);
    expect(view.sugestoes.receitaMensalCents).toBe(33334);
  });

  it("média com resto: 2 meses somando 100001 -> 50001 (Math.round)", async () => {
    const db = newDb();
    await db.incomes.bulkAdd([
      income({ amount_cents: 50000, received_date: "2026-03-05" }),
      income({ amount_cents: 50001, received_date: "2026-05-05" }),
    ]);

    const view = await getFinancialPeace(db, TODAY);

    expect(view.sugestoes.receitaMesesConsiderados).toEqual(["2026-03", "2026-05"]);
    expect(view.sugestoes.receitaMensalCents).toBe(50001);
  });

  it("sem receita recebida: sugestão null e resultado null", async () => {
    const db = newDb();
    await db.incomes.add(
      income({ amount_cents: 300000, received_date: "2026-05-05", is_received: false }),
    );

    const view = await getFinancialPeace(db, TODAY);

    expect(view.sugestoes.receitaMensalCents).toBeNull();
    expect(view.sugestoes.receitaMesesConsiderados).toEqual([]);
    expect(view.efetivo.receitaMensalCents).toEqual({ valorCents: null, origem: "vazio" });
    expect(view.resultado).toBeNull();
  });

  it("parcela soma só financing active e patrimônio soma só metas active", async () => {
    const db = newDb();
    await db.legal_debtors.bulkAdd([
      legalDebtor({ debt_type: "financing", status: "active", installment_amount_cents: 120000 }),
      legalDebtor({ debt_type: "financing", status: "active", installment_amount_cents: 80000 }),
      legalDebtor({ debt_type: "loan", status: "active", installment_amount_cents: 50000 }),
      legalDebtor({ debt_type: "financing", status: "paid", installment_amount_cents: 30000 }),
      legalDebtor({ debt_type: "financing", status: "renegotiated", installment_amount_cents: 40000 }),
    ]);
    await db.savings_goals.bulkAdd([
      goal({ status: "active", current_amount_cents: 250000 }),
      goal({ status: "active", current_amount_cents: 150000 }),
      goal({ status: "completed", current_amount_cents: 500000 }),
      goal({ status: "cancelled", current_amount_cents: 300000 }),
    ]);

    const view = await getFinancialPeace(db, TODAY);

    expect(view.sugestoes.parcelaFinanciamentoCents).toBe(200000);
    expect(view.sugestoes.patrimonioInvestidoCents).toBe(400000);
    expect(view.efetivo.parcelaFinanciamentoCents).toEqual({
      valorCents: 200000,
      origem: "sugerido",
    });
    expect(view.efetivo.patrimonioInvestidoAtualCents).toEqual({
      valorCents: 400000,
      origem: "sugerido",
    });
  });
});

describe("saveFinancialPeace — override por campo", () => {
  it("override sobrepõe a sugestão e null volta para ela", async () => {
    const db = newDb();
    await db.incomes.add(income({ amount_cents: 400000, received_date: "2026-05-05" }));

    const manual = await saveFinancialPeace(db, { receita_mensal_cents: 600000 }, TODAY);
    expect(manual.settings.receita_mensal_cents).toBe(600000);
    expect(manual.efetivo.receitaMensalCents).toEqual({
      valorCents: 600000,
      origem: "manual",
    });
    expect(manual.resultado?.recomendacoes.tetoGastosFixosCents).toBe(300000);

    const reset = await saveFinancialPeace(db, { receita_mensal_cents: null }, TODAY);
    expect(reset.settings.receita_mensal_cents).toBeNull();
    expect(reset.efetivo.receitaMensalCents).toEqual({
      valorCents: 400000,
      origem: "sugerido",
    });
    expect(reset.resultado?.recomendacoes.tetoGastosFixosCents).toBe(200000);
  });

  it("patch parcial: chave ausente mantém, null limpa e updated_at muda", async () => {
    const db = newDb();
    const first = await saveFinancialPeace(
      db,
      { receita_mensal_cents: 500000, gastos_fixos_sem_financiamento_cents: 120000 },
      TODAY,
    );

    const second = await saveFinancialPeace(
      db,
      { gastos_fixos_sem_financiamento_cents: null },
      TODAY,
    );

    expect(second.settings.receita_mensal_cents).toBe(500000);
    expect(second.settings.gastos_fixos_sem_financiamento_cents).toBeNull();
    expect(second.efetivo.gastosFixosSemFinanciamentoCents).toEqual({
      valorCents: null,
      origem: "vazio",
    });
    expect(second.settings.updated_at).not.toBe("");
    expect(first.settings.id).toBe("default");
  });

  it("updated_at muda entre dois saves e é ISO válido", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const db = newDb();

    vi.setSystemTime(new Date("2026-06-15T10:00:00.000Z"));
    const first = await saveFinancialPeace(db, { receita_mensal_cents: 500000 }, TODAY);
    expect(first.settings.updated_at).toBe("2026-06-15T10:00:00.000Z");

    vi.setSystemTime(new Date("2026-06-15T10:00:01.000Z"));
    const second = await saveFinancialPeace(db, { receita_mensal_cents: 600000 }, TODAY);
    expect(second.settings.updated_at).toBe("2026-06-15T10:00:01.000Z");

    expect(second.settings.updated_at).not.toBe(first.settings.updated_at);
    for (const value of [first.settings.updated_at, second.settings.updated_at]) {
      expect(new Date(value).toISOString()).toBe(value);
    }
  });

  it("campos sem sugestão viram 0 no cálculo quando vazios", async () => {
    const db = newDb();
    await saveFinancialPeace(db, { receita_mensal_cents: 500000 }, TODAY);

    const view = await getFinancialPeace(db, TODAY);
    expect(view.resultado?.gastosFixosTotaisCents).toBe(0);
    expect(view.resultado?.diagnostico.investimentoMensal.atualCents).toBe(0);
    expect(view.resultado?.diagnostico.reserva.atualCents).toBe(0);
  });

  it("rejeita negativo, não inteiro e receita <= 0 com 400", async () => {
    const db = newDb();

    await expect(
      saveFinancialPeace(db, { gastos_fixos_sem_financiamento_cents: -1 }, TODAY),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      saveFinancialPeace(db, { reserva_emergencia_atual_cents: 10.5 }, TODAY),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      saveFinancialPeace(db, { receita_mensal_cents: 0 }, TODAY),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      saveFinancialPeace(db, { receita_mensal_cents: -100 }, TODAY),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      saveFinancialPeace(db, { receita_mensal_cents: Number.NaN }, TODAY),
    ).rejects.toMatchObject({ status: 400 });
  });
});

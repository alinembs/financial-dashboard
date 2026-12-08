import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { FinanceDB } from "../db";
import { createCategory } from "./categories";
import { createIncome } from "./incomes";
import { createPaymentMethod } from "./paymentMethods";
import { createTransaction } from "./transactions";
import { createGoal, deposit } from "./savings";
import { createDebt, addPayment, createLegalDebt, payLegalDebt } from "./debts";
import { getMonthlyVariation, getSummary } from "./dashboard";

const dbs: FinanceDB[] = [];
function newDb(): FinanceDB {
  const db = new FinanceDB(`test-dashboard-${crypto.randomUUID()}`);
  dbs.push(db);
  return db;
}

afterEach(async () => {
  while (dbs.length) {
    const db = dbs.pop()!;
    db.close();
    await db.delete();
  }
});

describe("dashboard — competência por vencimento da fatura", () => {
  it("compra no cartão após fechamento conta no mês de vencimento (total, categoria, gráfico, carryover)", async () => {
    const db = newDb();
    const food = await createCategory(db, { name: "Alimentação", color: "#ef4444" });
    // Fecha dia 28, vence dia 05 do mês seguinte
    const card = await createPaymentMethod(db, {
      name: "Nubank",
      type: "credit_card",
      closing_day: 28,
      due_day: 5,
    });
    const pix = await createPaymentMethod(db, { name: "Pix", type: "pix" });

    // Receitas em março e abril
    await createIncome(db, {
      description: "Salário Mar",
      type: "salary",
      amount: 1000,
      received_date: "2026-03-05",
      is_received: true,
    });
    await createIncome(db, {
      description: "Salário Abr",
      type: "salary",
      amount: 1000,
      received_date: "2026-04-05",
      is_received: true,
    });

    // Compra no Pix em 28/03 -> conta em MARÇO (2026-03)
    await createTransaction(db, {
      type: "single",
      description: "Mercado Pix",
      amount: 200,
      date: "2026-03-28",
      category_id: food.id,
      payment_method_id: pix.id,
    });

    // Compra no Cartão em 28/03 (dia do fechamento!) -> vai para fatura que fecha 28/04 e vence 05/05 (MAIO)
    await createTransaction(db, {
      type: "single",
      description: "Jantar Cartão",
      amount: 300,
      date: "2026-03-28",
      category_id: food.id,
      payment_method_id: card.id,
    });

    // Compra no Cartão em 20/03 (antes do fechamento 28/03) -> fatura vence 05/04 (ABRIL)
    await createTransaction(db, {
      type: "single",
      description: "Almoço Cartão",
      amount: 150,
      date: "2026-03-20",
      category_id: food.id,
      payment_method_id: card.id,
    });

    const mar = await getSummary(db, "2026-03", "2026-03-29");
    expect(mar.total_spent).toBe(200);
    expect(mar.by_category).toEqual([
      expect.objectContaining({ category: "Alimentação", total: 200, percentage: 100 }),
    ]);
    expect(mar.sobra_anterior).toBe(0);
    expect(mar.disponivel).toBe(800); // 1000 - 200

    const abr = await getSummary(db, "2026-04", "2026-04-10");
    expect(abr.total_spent).toBe(150); // só o Almoço Cartão (vence 05/04)
    expect(abr.sobra_anterior).toBe(800); // carryover de março
    expect(abr.disponivel).toBe(1650); // 800 + 1000 - 150

    const mai = await getSummary(db, "2026-05", "2026-05-10");
    expect(mai.total_spent).toBe(300); // Jantar Cartão comprado no dia do fechamento 28/03 -> vence 05/05
    expect(mai.sobra_anterior).toBe(1650);
    expect(mai.disponivel).toBe(1350); // 1650 + 0 - 300

    const variation = await getMonthlyVariation(db, 3, "2026-05", "2026-05-10");
    expect(variation).toEqual([
      { month: "2026-03", total: 200, variation: null },
      { month: "2026-04", total: 150, variation: -25 },
      { month: "2026-05", total: 300, variation: 100 },
    ]);
  });

  it("considera aportes de poupança e pagamentos de dívidas no comprometido e net_worth", async () => {
    const db = newDb();
    await createIncome(db, {
      description: "Salário",
      type: "salary",
      amount: 2000,
      received_date: "2026-03-01",
      is_received: true,
    });

    const goal = await createGoal(db, {
      name: "Reserva",
      target_amount: 1000,
      target_date: "2027-01-01",
    });
    await deposit(db, goal.id, { amount: 950, date: "2026-03-10" });

    const phys = await createDebt(db, {
      name: "João",
      original_amount: 500,
      due_date: "2026-03-15",
    });
    await addPayment(db, phys.id, { amount: 100, payment_date: "2026-03-12" });

    const legal = await createLegalDebt(db, {
      institution_name: "Banco",
      debt_type: "loan",
      contracted_amount: 1000,
      total_installments: 10,
      installment_amount: 100,
      due_day: 20,
    });
    await payLegalDebt(db, legal.id, {
      installment_number: 1,
      amount_paid: 100,
      payment_date: "2026-03-12",
    });

    const summary = await getSummary(db, "2026-03", "2026-03-13");
    expect(summary.aportes_mes).toBe(950);
    expect(summary.dividas_fisicas_mes).toBe(100);
    expect(summary.dividas_juridicas_mes).toBe(100);
    expect(summary.dividas_pagas_mes).toBe(200);
    expect(summary.comprometido).toBe(1150);
    expect(summary.disponivel).toBe(850); // 2000 - 1150
    expect(summary.disponivel_fixo).toBe(950);
    expect(summary.disponivel_total).toBe(1800);
    expect(summary.total_saved_in_goals).toBe(950);
    expect(summary.total_physical_debt).toBe(400);
    expect(summary.total_legal_debt).toBe(900);
    expect(summary.net_worth).toBe(-350); // 950 - 400 - 900
    expect(summary.alerts.goals_near_completion).toBe(1);
    expect(summary.alerts.physical_debts_due_soon).toBe(1);
  });

  it("projeção de fluxo de caixa usa mês do vencimento para parcelas no cartão", async () => {
    const db = newDb();
    const card = await createPaymentMethod(db, {
      name: "Visa",
      type: "credit_card",
      closing_day: 10,
      due_day: 20,
    });
    // Parcela 1 em 2026-03 (vence 2026-03-20), Parcela 2 em 2026-04 (vence 2026-04-20)
    await createTransaction(db, {
      type: "installment",
      description: "Notebook",
      amount: 1000,
      date: "2026-03-05",
      installments_count: 2,
      payment_method_id: card.id,
    });

    const summary = await getSummary(db, "2026-03", "2026-03-15");
    expect(summary.parcelamentos_mes).toBe(500);
    expect(summary.active_installments).toHaveLength(1);
    expect(summary.active_installments[0]).toMatchObject({
      description: "Notebook (1/2)",
      total_amount: 1000,
      total_parcelas: 2,
      remaining: 2,
      next_due: "2026-03-20",
    });
    // Projeção para 2026-04 (offset +1 de 2026-03) deve ter os 500 da 2ª parcela
    expect(summary.cash_flow_projection[0]).toMatchObject({
      month: "2026-04",
      expected_expenses: 500,
      net_projection: -500,
    });
  });
});

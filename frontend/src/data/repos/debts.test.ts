import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, formatIsoDate, parseIsoDate, todayLocal } from "../../domain/shared";
import { createDb, type FinanceDB } from "../db";
import type { LegalDebtPayment, LegalDebtor, PhysicalDebtPayment, PhysicalDebtor } from "../types";
import * as repo from "./debts";

const TS = "2026-01-01T00:00:00.000Z";
const uid = () => crypto.randomUUID();

const opened: FinanceDB[] = [];

function newDb(): FinanceDB {
  const db = createDb(`financial-dashboard-test-${uid()}`);
  opened.push(db);
  return db;
}

afterEach(async () => {
  while (opened.length > 0) {
    const db = opened.pop()!;
    await db.delete();
  }
  vi.restoreAllMocks();
});

// ── fixtures ──────────────────────────────────────────────────────────────────

function physicalDebt(over: Partial<PhysicalDebtor> = {}): PhysicalDebtor {
  return {
    id: uid(),
    name: "Ana",
    contact: null,
    original_amount_cents: 10000,
    current_balance_cents: 10000,
    due_date: null,
    status: "active",
    notes: null,
    created_at: TS,
    updated_at: TS,
    ...over,
  };
}

function physicalPayment(over: Partial<PhysicalDebtPayment> = {}): PhysicalDebtPayment {
  return {
    id: uid(),
    debtor_id: "debtor",
    amount_cents: 1000,
    payment_date: "2026-01-10",
    note: null,
    created_at: TS,
    ...over,
  };
}

function legalDebt(over: Partial<LegalDebtor> = {}): LegalDebtor {
  return {
    id: uid(),
    institution_name: "Banco",
    debt_type: "loan",
    contracted_amount_cents: 10000,
    total_installments: 4,
    current_installment: 1,
    installment_amount_cents: 2500,
    outstanding_balance_cents: 10000,
    due_day: 10,
    next_due_date: "2026-02-10",
    interest_rate: null,
    status: "active",
    notes: null,
    created_at: TS,
    updated_at: TS,
    ...over,
  };
}

function legalPayment(over: Partial<LegalDebtPayment> = {}): LegalDebtPayment {
  return {
    id: uid(),
    legal_debtor_id: "debt",
    installment_number: 1,
    amount_paid_cents: 1000,
    payment_date: "2026-01-10",
    note: null,
    created_at: TS,
    ...over,
  };
}

/** Mesmo cálculo de `calcNextDueDate` do service, para checar `next_due_date`. */
function nextDue(dueDay: number, from: string = todayLocal()): string {
  const { y, m } = parseIsoDate(from);
  const total = y * 12 + (m - 1) + 1;
  const year = Math.floor(total / 12);
  const month = total - year * 12 + 1;
  return formatIsoDate(year, month, Math.min(dueDay, 28));
}

// ── devedores físicos ─────────────────────────────────────────────────────────

describe("listDebts", () => {
  it("ordena por due_date NULLS LAST e devolve dinheiro em reais", async () => {
    const db = newDb();
    await db.physical_debtors.bulkAdd([
      physicalDebt({ name: "Sem data", due_date: null }),
      physicalDebt({ name: "Fevereiro", due_date: "2026-02-10" }),
      physicalDebt({ name: "Janeiro", due_date: "2026-01-10" }),
    ]);

    const rows = await repo.listDebts(db);

    expect(rows.map((row) => row.name)).toEqual(["Janeiro", "Fevereiro", "Sem data"]);
    expect(rows[0].original_amount).toBe(100);
    expect(rows[0].current_balance).toBe(100);
    expect(rows[0]).not.toHaveProperty("original_amount_cents");
    expect(rows[0]).not.toHaveProperty("current_balance_cents");
  });

  it("filtra por status e rejeita status inválido com 400", async () => {
    const db = newDb();
    await db.physical_debtors.bulkAdd([
      physicalDebt({ name: "Ativa" }),
      physicalDebt({ name: "Paga", status: "paid" }),
    ]);

    const paid = await repo.listDebts(db, { status: "paid" });
    expect(paid.map((row) => row.name)).toEqual(["Paga"]);

    await expect(repo.listDebts(db, { status: "nope" as never })).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe("createDebt", () => {
  it("grava o saldo inicial em centavos e devolve em reais", async () => {
    const db = newDb();

    const created = await repo.createDebt(db, {
      name: "Carlos",
      original_amount: "150.25",
      due_date: "2026-03-01",
    });

    expect(created.original_amount).toBe(150.25);
    expect(created.current_balance).toBe(150.25);
    expect(created.status).toBe("active");

    const stored = await db.physical_debtors.get(created.id);
    expect(stored?.original_amount_cents).toBe(15025);
    expect(stored?.current_balance_cents).toBe(15025);
  });

  it("rejeita valor não positivo e data inválida com 400", async () => {
    const db = newDb();

    await expect(repo.createDebt(db, { name: "X", original_amount: 0 })).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      repo.createDebt(db, { name: "X", original_amount: 10, due_date: "01/02/2026" }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("getDebt", () => {
  it("404 quando a dívida não existe", async () => {
    await expect(repo.getDebt(newDb(), "missing")).rejects.toMatchObject({ status: 404 });
  });

  it("devolve pagamentos com balance_after (ordem DESC)", async () => {
    const db = newDb();
    const debt = physicalDebt();
    await db.physical_debtors.add(debt);
    await db.physical_debt_payments.bulkAdd([
      physicalPayment({ debtor_id: debt.id, amount_cents: 3000, payment_date: "2026-01-01" }),
      physicalPayment({ debtor_id: debt.id, amount_cents: 2000, payment_date: "2026-01-02" }),
    ]);

    const result = await repo.getDebt(db, debt.id);

    expect(result.payments.map((p) => p.amount)).toEqual([20, 30]);
    expect(result.payments.map((p) => p.balance_after)).toEqual([50, 70]);
    expect(result.current_balance).toBe(100);
  });
});

describe("updateDebt", () => {
  it("404 e atualização parcial", async () => {
    const db = newDb();
    await expect(repo.updateDebt(db, "missing", { name: "X" })).rejects.toMatchObject({
      status: 404,
    });

    const debt = physicalDebt();
    await db.physical_debtors.add(debt);

    const updated = await repo.updateDebt(db, debt.id, {
      name: "Ana Maria",
      status: "renegotiated",
      notes: "acordo",
    });

    expect(updated.name).toBe("Ana Maria");
    expect(updated.status).toBe("renegotiated");
    expect(updated.notes).toBe("acordo");
    expect((await db.physical_debtors.get(debt.id))?.name).toBe("Ana Maria");
  });

  it("rejeita corpo vazio com 400", async () => {
    const db = newDb();
    const debt = physicalDebt();
    await db.physical_debtors.add(debt);

    await expect(repo.updateDebt(db, debt.id, {})).rejects.toMatchObject({ status: 400 });
  });
});

describe("deleteDebt", () => {
  it("404 quando não existe", async () => {
    await expect(repo.deleteDebt(newDb(), "missing", true)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("exige confirm para dívida ativa e apaga pagamentos", async () => {
    const db = newDb();
    const debt = physicalDebt();
    await db.physical_debtors.add(debt);
    await db.physical_debt_payments.add(physicalPayment({ debtor_id: debt.id }));

    await expect(repo.deleteDebt(db, debt.id)).rejects.toMatchObject({ status: 400 });
    expect(await db.physical_debtors.get(debt.id)).toBeDefined();

    await repo.deleteDebt(db, debt.id, true);

    expect(await db.physical_debtors.get(debt.id)).toBeUndefined();
    expect(await db.physical_debt_payments.count()).toBe(0);
  });

  it("apaga dívida já paga sem confirm", async () => {
    const db = newDb();
    const debt = physicalDebt({ status: "paid", current_balance_cents: 0 });
    await db.physical_debtors.add(debt);

    await repo.deleteDebt(db, debt.id);

    expect(await db.physical_debtors.get(debt.id)).toBeUndefined();
  });
});

describe("addPayment", () => {
  it("reduz o saldo e mantém status active", async () => {
    const db = newDb();
    const debt = physicalDebt({ original_amount_cents: 10000, current_balance_cents: 10000 });
    await db.physical_debtors.add(debt);

    const result = await repo.addPayment(db, debt.id, { amount: 40 });

    expect(result.payment.amount).toBe(40);
    expect(result.payment.payment_date).toBe(todayLocal());
    expect(result.debt.current_balance).toBe(60);
    expect(result.debt.status).toBe("active");
  });

  it("zera o saldo e marca como paid", async () => {
    const db = newDb();
    const debt = physicalDebt({ original_amount_cents: 10000, current_balance_cents: 4000 });
    await db.physical_debtors.add(debt);
    // Saldo de 40,00 = 100,00 original - 60,00 já pagos.
    await db.physical_debt_payments.add(
      physicalPayment({ debtor_id: debt.id, amount_cents: 6000, payment_date: "2026-01-01" }),
    );

    const result = await repo.addPayment(db, debt.id, { amount: "40.00" });

    expect(result.debt.current_balance).toBe(0);
    expect(result.debt.status).toBe("paid");
    expect((await db.physical_debtors.get(debt.id))?.status).toBe("paid");
  });

  it("404, 400 para valor acima do saldo e 400 para dívida paga", async () => {
    const db = newDb();
    await expect(repo.addPayment(db, "missing", { amount: 1 })).rejects.toMatchObject({
      status: 404,
    });

    const active = physicalDebt({ current_balance_cents: 1000 });
    await db.physical_debtors.add(active);
    await expect(repo.addPayment(db, active.id, { amount: 10.01 })).rejects.toMatchObject({
      status: 400,
    });

    const paid = physicalDebt({ status: "paid", current_balance_cents: 0 });
    await db.physical_debtors.add(paid);
    await expect(repo.addPayment(db, paid.id, { amount: 1 })).rejects.toMatchObject({
      status: 400,
    });
  });

  it("mantém status renegotiated mesmo ao receber pagamento parcial ou total", async () => {
    const db = newDb();
    const debt = physicalDebt({
      original_amount_cents: 5000,
      current_balance_cents: 5000,
      status: "renegotiated",
    });
    await db.physical_debtors.add(debt);

    const partial = await repo.addPayment(db, debt.id, { amount: 20 });
    expect(partial.debt.status).toBe("renegotiated");
    expect(partial.debt.current_balance).toBe(30);

    const final = await repo.addPayment(db, debt.id, { amount: 30 });
    expect(final.debt.status).toBe("renegotiated");
    expect(final.debt.current_balance).toBe(0);
  });

  it("é atômico: falha na atualização do devedor reverte o pagamento inserido", async () => {
    const db = newDb();
    const debt = physicalDebt({ current_balance_cents: 5000 });
    await db.physical_debtors.add(debt);

    vi.spyOn(db.physical_debtors, "update").mockRejectedValueOnce(new Error("boom"));

    await expect(repo.addPayment(db, debt.id, { amount: 10 })).rejects.toThrow("boom");

    expect((await db.physical_debtors.get(debt.id))?.current_balance_cents).toBe(5000);
    expect(await db.physical_debt_payments.count()).toBe(0);
  });

  it("deleteDebt é atômico: falha ao apagar devedor reverte a exclusão dos pagamentos", async () => {
    const db = newDb();
    const debt = physicalDebt({ status: "paid", current_balance_cents: 0 });
    await db.physical_debtors.add(debt);
    await db.physical_debt_payments.add(physicalPayment({ debtor_id: debt.id, amount_cents: 1000 }));

    vi.spyOn(db.physical_debtors, "delete").mockRejectedValueOnce(new Error("boom"));

    await expect(repo.deleteDebt(db, debt.id, true)).rejects.toThrow("boom");

    expect(await db.physical_debtors.get(debt.id)).toBeDefined();
    expect(await db.physical_debt_payments.count()).toBe(1);
  });
});

describe("listPayments", () => {
  it("pagina, ordena DESC e conta o total", async () => {
    const db = newDb();
    const debt = physicalDebt();
    await db.physical_debtors.add(debt);
    await db.physical_debt_payments.bulkAdd([
      physicalPayment({ debtor_id: debt.id, amount_cents: 1000, payment_date: "2026-01-01" }),
      physicalPayment({ debtor_id: debt.id, amount_cents: 2000, payment_date: "2026-01-02" }),
      physicalPayment({ debtor_id: debt.id, amount_cents: 3000, payment_date: "2026-01-03" }),
    ]);

    const page1 = await repo.listPayments(db, debt.id, 1, 2);

    expect(page1.total).toBe(3);
    expect(page1.rows.map((row) => row.amount)).toEqual([30, 20]);
    expect(page1.rows[0].balance_after).toBe(40);

    const page2 = await repo.listPayments(db, debt.id, 2, 2);
    expect(page2.rows.map((row) => row.amount)).toEqual([10]);
  });

  it("404 quando a dívida não existe", async () => {
    await expect(repo.listPayments(newDb(), "missing")).rejects.toMatchObject({ status: 404 });
  });
});

describe("upcomingAlerts (físico)", () => {
  it("só dívidas ativas vencendo em até 7 dias, ordenadas", async () => {
    const db = newDb();
    const today = todayLocal();
    await db.physical_debtors.bulkAdd([
      physicalDebt({ name: "Hoje", due_date: today }),
      physicalDebt({ name: "Sete dias", due_date: addDays(today, 7) }),
      physicalDebt({ name: "Oito dias", due_date: addDays(today, 8) }),
      physicalDebt({ name: "Ontem", due_date: addDays(today, -1) }),
      physicalDebt({ name: "Paga", due_date: today, status: "paid" }),
      physicalDebt({ name: "Sem data", due_date: null }),
    ]);

    const rows = await repo.upcomingAlerts(db);

    expect(rows.map((row) => row.name)).toEqual(["Hoje", "Sete dias"]);
    expect(rows[0].current_balance).toBe(100);
  });
});

// ── devedores jurídicos ───────────────────────────────────────────────────────

describe("listLegalDebts", () => {
  it("ordena por next_due_date NULLS LAST e filtra por status/tipo", async () => {
    const db = newDb();
    await db.legal_debtors.bulkAdd([
      legalDebt({ institution_name: "Sem data", next_due_date: null }),
      legalDebt({ institution_name: "Fev", next_due_date: "2026-02-10" }),
      legalDebt({ institution_name: "Jan", next_due_date: "2026-01-10" }),
      legalDebt({
        institution_name: "Financiamento",
        debt_type: "financing",
        next_due_date: "2026-01-05",
      }),
      legalDebt({ institution_name: "Paga", status: "paid", next_due_date: "2026-01-01" }),
    ]);

    const rows = await repo.listLegalDebts(db);
    expect(rows.map((row) => row.institution_name)).toEqual([
      "Paga",
      "Financiamento",
      "Jan",
      "Fev",
      "Sem data",
    ]);
    expect(rows[0].contracted_amount).toBe(100);
    expect(rows[0].outstanding_balance).toBe(100);

    const active = await repo.listLegalDebts(db, { status: "active", type: "financing" });
    expect(active.map((row) => row.institution_name)).toEqual(["Financiamento"]);
  });
});

describe("createLegalDebt", () => {
  it("zera o saldo a partir do contratado e calcula next_due_date", async () => {
    const db = newDb();

    const created = await repo.createLegalDebt(db, {
      institution_name: "Banco X",
      debt_type: "loan",
      contracted_amount: 1000,
      total_installments: 4,
      installment_amount: 250,
      due_day: 31,
    });

    expect(created.current_installment).toBe(1);
    expect(created.outstanding_balance).toBe(1000);
    expect(created.status).toBe("active");
    expect(created.next_due_date).toBe(nextDue(31));

    const stored = await db.legal_debtors.get(created.id);
    expect(stored?.outstanding_balance_cents).toBe(100000);
  });

  it("400 para tipo inválido e due_day fora de 1..31", async () => {
    const db = newDb();
    const valid = {
      institution_name: "B",
      debt_type: "loan",
      contracted_amount: 100,
      total_installments: 2,
      installment_amount: 50,
      due_day: 10,
    };

    await expect(repo.createLegalDebt(db, { ...valid, debt_type: "x" })).rejects.toMatchObject({
      status: 400,
    });
    await expect(repo.createLegalDebt(db, { ...valid, due_day: 32 })).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe("getLegalDebt", () => {
  it("404 quando não existe", async () => {
    await expect(repo.getLegalDebt(newDb(), "missing")).rejects.toMatchObject({ status: 404 });
  });

  it("devolve pagamentos em ordem DESC e dinheiro em reais", async () => {
    const db = newDb();
    const debt = legalDebt();
    await db.legal_debtors.add(debt);
    await db.legal_debt_payments.bulkAdd([
      legalPayment({
        legal_debtor_id: debt.id,
        amount_paid_cents: 2500,
        payment_date: "2026-01-05",
      }),
      legalPayment({
        legal_debtor_id: debt.id,
        amount_paid_cents: 1500,
        payment_date: "2026-01-09",
      }),
    ]);

    const result = await repo.getLegalDebt(db, debt.id);

    expect(result.payments.map((p) => p.amount_paid)).toEqual([15, 25]);
    expect(result.outstanding_balance).toBe(100);
  });
});

describe("updateLegalDebt", () => {
  it("404 quando não existe", async () => {
    await expect(repo.updateLegalDebt(newDb(), "missing", { notes: "x" })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("recalcula next_due_date quando due_day muda", async () => {
    const db = newDb();
    const debt = legalDebt({ next_due_date: "2026-02-10" });
    await db.legal_debtors.add(debt);

    const updated = await repo.updateLegalDebt(db, debt.id, { due_day: 20 });

    expect(updated.due_day).toBe(20);
    expect(updated.next_due_date).toBe(nextDue(20, "2026-02-10"));
  });

  it("aceita status defaulted e rejeita corpo vazio", async () => {
    const db = newDb();
    const debt = legalDebt();
    await db.legal_debtors.add(debt);

    const updated = await repo.updateLegalDebt(db, debt.id, { status: "defaulted" });
    expect(updated.status).toBe("defaulted");

    await expect(repo.updateLegalDebt(db, debt.id, {})).rejects.toMatchObject({ status: 400 });
  });
});

describe("deleteLegalDebt", () => {
  it("exclui de verdade a dívida e os pagamentos", async () => {
    const db = newDb();
    const debt = legalDebt();
    await db.legal_debtors.add(debt);
    await db.legal_debt_payments.add(legalPayment({ legal_debtor_id: debt.id }));

    await repo.deleteLegalDebt(db, debt.id);

    expect(await db.legal_debtors.get(debt.id)).toBeUndefined();
    expect(await db.legal_debt_payments.count()).toBe(0);
  });

  it("404 quando não existe", async () => {
    await expect(repo.deleteLegalDebt(newDb(), "missing")).rejects.toMatchObject({ status: 404 });
  });
});

describe("payLegalDebt", () => {
  it("avança a parcela, reduz o saldo e recalcula next_due_date", async () => {
    const db = newDb();
    const debt = legalDebt({ next_due_date: "2026-02-10" });
    await db.legal_debtors.add(debt);

    const result = await repo.payLegalDebt(db, debt.id, {
      installment_number: 1,
      amount_paid: 25,
    });

    expect(result.payment.amount_paid).toBe(25);
    expect(result.payment.payment_date).toBe(todayLocal());
    expect(result.debt.current_installment).toBe(2);
    expect(result.debt.outstanding_balance).toBe(75);
    expect(result.debt.status).toBe("active");
    expect(result.debt.next_due_date).toBe(nextDue(10, "2026-02-10"));
  });

  it("quita quando o saldo zera: status paid e next_due_date null", async () => {
    const db = newDb();
    const debt = legalDebt({ contracted_amount_cents: 10000, outstanding_balance_cents: 3000 });
    await db.legal_debtors.add(debt);
    // Saldo de 30,00 = 100,00 contratado - 70,00 já pagos.
    await db.legal_debt_payments.add(
      legalPayment({ legal_debtor_id: debt.id, amount_paid_cents: 7000 }),
    );

    const result = await repo.payLegalDebt(db, debt.id, {
      installment_number: 2,
      amount_paid: 30,
    });

    expect(result.debt.outstanding_balance).toBe(0);
    expect(result.debt.status).toBe("paid");
    expect(result.debt.next_due_date).toBeNull();
  });

  it("quita ao passar da última parcela mesmo com saldo restante", async () => {
    const db = newDb();
    const debt = legalDebt({ total_installments: 1, current_installment: 1 });
    await db.legal_debtors.add(debt);

    const result = await repo.payLegalDebt(db, debt.id, {
      installment_number: 1,
      amount_paid: 10,
    });

    expect(result.debt.current_installment).toBe(2);
    expect(result.debt.outstanding_balance).toBe(90);
    expect(result.debt.status).toBe("paid");
    expect(result.debt.next_due_date).toBeNull();
  });

  it("404 e 400 para dívida não ativa", async () => {
    const db = newDb();
    await expect(
      repo.payLegalDebt(db, "missing", { installment_number: 1, amount_paid: 10 }),
    ).rejects.toMatchObject({ status: 404 });

    const debt = legalDebt({ status: "defaulted" });
    await db.legal_debtors.add(debt);
    await expect(
      repo.payLegalDebt(db, debt.id, { installment_number: 1, amount_paid: 10 }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("é atômico: falha na atualização da dívida jurídica reverte o pagamento inserido", async () => {
    const db = newDb();
    const debt = legalDebt();
    await db.legal_debtors.add(debt);

    vi.spyOn(db.legal_debtors, "update").mockRejectedValueOnce(new Error("boom"));

    await expect(
      repo.payLegalDebt(db, debt.id, { installment_number: 1, amount_paid: 10 }),
    ).rejects.toThrow("boom");

    const after = await db.legal_debtors.get(debt.id);
    expect(after?.outstanding_balance_cents).toBe(10000);
    expect(after?.current_installment).toBe(1);
    expect(await db.legal_debt_payments.count()).toBe(0);
  });

  it("deleteLegalDebt é atômico: falha ao apagar dívida reverte exclusão dos pagamentos", async () => {
    const db = newDb();
    const debt = legalDebt();
    await db.legal_debtors.add(debt);
    await db.legal_debt_payments.add(legalPayment({ legal_debtor_id: debt.id }));

    vi.spyOn(db.legal_debtors, "delete").mockRejectedValueOnce(new Error("boom"));

    await expect(repo.deleteLegalDebt(db, debt.id)).rejects.toThrow("boom");

    expect(await db.legal_debtors.get(debt.id)).toBeDefined();
    expect(await db.legal_debt_payments.count()).toBe(1);
  });
});

describe("listLegalDebtPayments", () => {
  it("pagina, ordena DESC e conta o total", async () => {
    const db = newDb();
    const debt = legalDebt();
    await db.legal_debtors.add(debt);
    await db.legal_debt_payments.bulkAdd([
      legalPayment({
        legal_debtor_id: debt.id,
        amount_paid_cents: 1000,
        payment_date: "2026-01-01",
      }),
      legalPayment({
        legal_debtor_id: debt.id,
        amount_paid_cents: 2000,
        payment_date: "2026-01-02",
      }),
      legalPayment({
        legal_debtor_id: debt.id,
        amount_paid_cents: 3000,
        payment_date: "2026-01-03",
      }),
    ]);

    const result = await repo.listLegalDebtPayments(db, debt.id, 1, 2);

    expect(result.total).toBe(3);
    expect(result.rows.map((row) => row.amount_paid)).toEqual([30, 20]);
  });

  it("404 quando a dívida não existe", async () => {
    await expect(repo.listLegalDebtPayments(newDb(), "missing")).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("alertsUpcomingLegalDebts", () => {
  it("só dívidas ativas em até 7 dias, com o SELECT enxuto do service", async () => {
    const db = newDb();
    const today = todayLocal();
    await db.legal_debtors.bulkAdd([
      legalDebt({ institution_name: "Hoje", next_due_date: today }),
      legalDebt({ institution_name: "Sete", next_due_date: addDays(today, 7) }),
      legalDebt({ institution_name: "Oito", next_due_date: addDays(today, 8) }),
      legalDebt({ institution_name: "Paga", next_due_date: today, status: "paid" }),
    ]);

    const rows = await repo.alertsUpcomingLegalDebts(db);

    expect(rows.map((row) => row.institution_name)).toEqual(["Hoje", "Sete"]);
    expect(Object.keys(rows[0]).sort()).toEqual(
      [
        "current_installment",
        "debt_type",
        "id",
        "institution_name",
        "installment_amount",
        "next_due_date",
        "total_installments",
      ].sort(),
    );
    expect(rows[0].installment_amount).toBe(25);
  });
});

describe("summaryLegalDebts", () => {
  it("soma apenas dívidas ativas, agrupa por tipo e limita next_payments", async () => {
    const db = newDb();
    const today = todayLocal();
    await db.legal_debtors.bulkAdd([
      legalDebt({
        debt_type: "loan",
        outstanding_balance_cents: 10000,
        next_due_date: addDays(today, 1),
      }),
      legalDebt({
        debt_type: "loan",
        outstanding_balance_cents: 5000,
        next_due_date: addDays(today, 3),
      }),
      legalDebt({
        debt_type: "financing",
        outstanding_balance_cents: 30000,
        next_due_date: addDays(today, 2),
      }),
      legalDebt({ debt_type: "other", outstanding_balance_cents: 99999, status: "paid" }),
      legalDebt({
        debt_type: "other",
        outstanding_balance_cents: 1000,
        next_due_date: null,
      }),
    ]);

    const summary = await repo.summaryLegalDebts(db);

    expect(summary.total_legal_debt).toBe(460);
    expect(summary.active_count).toBe(4);
    expect(summary.by_type).toEqual([
      { debt_type: "financing", total: 300, count: 1 },
      { debt_type: "loan", total: 150, count: 2 },
      { debt_type: "other", total: 10, count: 1 },
    ]);
    expect(summary.next_payments.map((row) => row.next_due_date)).toEqual([
      addDays(today, 1),
      addDays(today, 2),
      addDays(today, 3),
    ]);
  });
});

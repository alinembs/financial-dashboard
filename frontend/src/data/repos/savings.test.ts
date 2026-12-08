import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, todayLocal } from "../../domain/shared";
import { createDb, type FinanceDB } from "../db";
import type { SavingsGoal, SavingsTransaction } from "../types";
import * as repo from "./savings";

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

function goal(over: Partial<SavingsGoal> = {}): SavingsGoal {
  return {
    id: uid(),
    name: "Viagem",
    description: null,
    icon: null,
    color: null,
    target_amount_cents: 50000,
    current_amount_cents: 0,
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

function transaction(over: Partial<SavingsTransaction> = {}): SavingsTransaction {
  return {
    id: uid(),
    goal_id: "goal",
    type: "deposit",
    amount_cents: 1000,
    note: null,
    date: "2026-01-10",
    is_automatic: false,
    to_usable: false,
    created_at: TS,
    ...over,
  };
}

// ── goals ─────────────────────────────────────────────────────────────────────

describe("listGoals", () => {
  it("ordena por created_at DESC e devolve dinheiro em reais", async () => {
    const db = newDb();
    await db.savings_goals.bulkAdd([
      goal({ name: "Antiga", created_at: "2026-01-01T00:00:00.000Z" }),
      goal({ name: "Nova", created_at: "2026-03-01T00:00:00.000Z" }),
      goal({ name: "Meio", created_at: "2026-02-01T00:00:00.000Z" }),
    ]);

    const rows = await repo.listGoals(db);

    expect(rows.map((row) => row.name)).toEqual(["Nova", "Meio", "Antiga"]);
    expect(rows[0].target_amount).toBe(500);
    expect(rows[0].current_amount).toBe(0);
    expect(rows[0]).not.toHaveProperty("target_amount_cents");
  });

  it("filtra por status e rejeita status inválido com 400", async () => {
    const db = newDb();
    await db.savings_goals.bulkAdd([
      goal({ name: "Ativa" }),
      goal({ name: "Concluída", status: "completed" }),
    ]);

    const completed = await repo.listGoals(db, { status: "completed" });
    expect(completed.map((row) => row.name)).toEqual(["Concluída"]);

    await expect(repo.listGoals(db, { status: "nope" as never })).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe("createGoal", () => {
  it("cria meta ativa com saldo zero e dinheiro em centavos", async () => {
    const db = newDb();

    const created = await repo.createGoal(db, {
      name: "Notebook",
      target_amount: "4500.50",
      target_date: addDays(todayLocal(), 30),
    });

    expect(created.current_amount).toBe(0);
    expect(created.target_amount).toBe(4500.5);
    expect(created.status).toBe("active");
    expect(created.auto_contribution).toBe(false);

    const stored = await db.savings_goals.get(created.id);
    expect(stored?.target_amount_cents).toBe(450050);
  });

  it("400 para target_date no passado e auto_contribution sem auto_amount", async () => {
    const db = newDb();

    await expect(
      repo.createGoal(db, { name: "X", target_amount: 10, target_date: addDays(todayLocal(), -1) }),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      repo.createGoal(db, { name: "X", target_amount: 10, auto_contribution: true }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("getGoal", () => {
  it("404 quando a meta não existe", async () => {
    await expect(repo.getGoal(newDb(), "missing")).rejects.toMatchObject({ status: 404 });
  });

  it("devolve as transações em ordem de data DESC", async () => {
    const db = newDb();
    const target = goal();
    await db.savings_goals.add(target);
    await db.savings_transactions.bulkAdd([
      transaction({ goal_id: target.id, amount_cents: 1000, date: "2026-01-05" }),
      transaction({ goal_id: target.id, amount_cents: 2000, date: "2026-01-09" }),
    ]);

    const result = await repo.getGoal(db, target.id);

    expect(result.transactions.map((row) => row.amount)).toEqual([20, 10]);
    expect(result.target_amount).toBe(500);
  });
});

describe("updateGoal", () => {
  it("404 quando não existe", async () => {
    await expect(repo.updateGoal(newDb(), "missing", { name: "X" })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("atualiza target_amount em centavos", async () => {
    const db = newDb();
    const target = goal();
    await db.savings_goals.add(target);

    const updated = await repo.updateGoal(db, target.id, { target_amount: "999.99" });

    expect(updated.target_amount).toBe(999.99);
    expect((await db.savings_goals.get(target.id))?.target_amount_cents).toBe(99999);
  });

  it("400 para meta concluída e para corpo vazio", async () => {
    const db = newDb();
    const completed = goal({ status: "completed" });
    const active = goal();
    await db.savings_goals.bulkAdd([completed, active]);

    await expect(repo.updateGoal(db, completed.id, { name: "X" })).rejects.toMatchObject({
      status: 400,
    });
    await expect(repo.updateGoal(db, active.id, {})).rejects.toMatchObject({ status: 400 });
  });
});

describe("deleteGoal", () => {
  it("404 quando não existe", async () => {
    await expect(repo.deleteGoal(newDb(), "missing")).rejects.toMatchObject({ status: 404 });
  });

  it("400 para meta fechada e para saldo sem confirm_withdrawal", async () => {
    const db = newDb();
    const completed = goal({ status: "completed" });
    const withBalance = goal({ current_amount_cents: 1000 });
    await db.savings_goals.bulkAdd([completed, withBalance]);

    await expect(repo.deleteGoal(db, completed.id)).rejects.toMatchObject({ status: 400 });
    await expect(repo.deleteGoal(db, withBalance.id)).rejects.toMatchObject({ status: 400 });
  });

  it("cancela, zera o saldo e registra o saque automático", async () => {
    const db = newDb();
    const target = goal();
    await db.savings_goals.add(target);
    await repo.deposit(db, target.id, { amount: 20 });

    const result = await repo.deleteGoal(db, target.id, true);

    expect(result).toEqual({ id: target.id, status: "cancelled" });

    const stored = await db.savings_goals.get(target.id);
    expect(stored?.status).toBe("cancelled");
    expect(stored?.current_amount_cents).toBe(0);

    const withdrawal = (await db.savings_transactions.toArray()).find(
      (tx) => tx.type === "withdrawal",
    );
    expect(withdrawal).toMatchObject({
      amount_cents: 2000,
      note: "Auto-withdrawal on cancellation",
      date: todayLocal(),
    });
  });
});

// ── movimentações ─────────────────────────────────────────────────────────────

describe("deposit", () => {
  it("soma o depósito ao saldo e devolve dinheiro em reais", async () => {
    const db = newDb();
    const target = goal();
    await db.savings_goals.add(target);

    const result = await repo.deposit(db, target.id, { amount: 40, is_automatic: true });

    expect(result.transaction.amount).toBe(40);
    expect(result.transaction.is_automatic).toBe(true);
    expect(result.transaction.to_usable).toBe(false);
    expect(result.goal.current_amount).toBe(40);
    expect(result.goal.status).toBe("active");
  });

  it("marca a meta como completed ao atingir o alvo", async () => {
    const db = newDb();
    const target = goal({ target_amount_cents: 5000 });
    await db.savings_goals.add(target);

    const result = await repo.deposit(db, target.id, { amount: 50 });

    expect(result.goal.current_amount).toBe(50);
    expect(result.goal.status).toBe("completed");
    expect((await db.savings_goals.get(target.id))?.status).toBe("completed");
  });

  it("404 e 400 para meta não ativa", async () => {
    const db = newDb();
    await expect(repo.deposit(db, "missing", { amount: 1 })).rejects.toMatchObject({
      status: 404,
    });

    const cancelled = goal({ status: "cancelled" });
    await db.savings_goals.add(cancelled);
    await expect(repo.deposit(db, cancelled.id, { amount: 1 })).rejects.toMatchObject({
      status: 400,
    });
  });

  it("é atômico: falha na atualização da meta reverte a transação inserida", async () => {
    const db = newDb();
    const target = goal({ current_amount_cents: 1000 });
    await db.savings_goals.add(target);

    vi.spyOn(db.savings_goals, "update").mockRejectedValueOnce(new Error("boom"));

    await expect(repo.deposit(db, target.id, { amount: 10 })).rejects.toThrow("boom");

    expect((await db.savings_goals.get(target.id))?.current_amount_cents).toBe(1000);
    expect(await db.savings_transactions.count()).toBe(0);
  });

  it("deleteGoal é atômico: falha ao cancelar meta reverte o saque automático", async () => {
    const db = newDb();
    const target = goal({ current_amount_cents: 2500 });
    await db.savings_goals.add(target);

    vi.spyOn(db.savings_goals, "update").mockRejectedValueOnce(new Error("boom"));

    await expect(repo.deleteGoal(db, target.id, true)).rejects.toThrow("boom");

    expect((await db.savings_goals.get(target.id))?.status).toBe("active");
    expect((await db.savings_goals.get(target.id))?.current_amount_cents).toBe(2500);
    expect(await db.savings_transactions.count()).toBe(0);
  });
});

describe("withdraw", () => {
  it("subtrai o saque e grava to_usable", async () => {
    const db = newDb();
    const target = goal();
    await db.savings_goals.add(target);
    await repo.deposit(db, target.id, { amount: 50 });

    const result = await repo.withdraw(db, target.id, { amount: 20, to_usable: true });

    expect(result.transaction.amount).toBe(20);
    expect(result.transaction.to_usable).toBe(true);
    expect(result.goal.current_amount).toBe(30);

    const stored = (await db.savings_transactions.toArray()).find((tx) => tx.type === "withdrawal");
    expect(stored?.to_usable).toBe(true);
  });

  it("rejeita saque maior que o saldo com 400", async () => {
    const db = newDb();
    const target = goal({ current_amount_cents: 1000 });
    await db.savings_goals.add(target);

    await expect(repo.withdraw(db, target.id, { amount: 10.01 })).rejects.toMatchObject({
      status: 400,
    });
    expect(await db.savings_transactions.count()).toBe(0);
  });

  it("404 quando a meta não existe", async () => {
    await expect(repo.withdraw(newDb(), "missing", { amount: 1 })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("listTransactions", () => {
  it("pagina, ordena DESC e filtra por tipo", async () => {
    const db = newDb();
    const target = goal();
    await db.savings_goals.add(target);
    await db.savings_transactions.bulkAdd([
      transaction({ goal_id: target.id, amount_cents: 1000, date: "2026-01-01" }),
      transaction({
        goal_id: target.id,
        type: "withdrawal",
        amount_cents: 500,
        date: "2026-01-02",
      }),
      transaction({ goal_id: target.id, amount_cents: 2000, date: "2026-01-03" }),
    ]);

    const page1 = await repo.listTransactions(db, target.id, 1, 2);
    expect(page1.total).toBe(3);
    expect(page1.rows.map((row) => row.amount)).toEqual([20, 5]);

    const withdrawals = await repo.listTransactions(db, target.id, 1, 20, "withdrawal");
    expect(withdrawals.total).toBe(1);
    expect(withdrawals.rows.map((row) => row.type)).toEqual(["withdrawal"]);
  });

  it("404 quando a meta não existe", async () => {
    await expect(repo.listTransactions(newDb(), "missing")).rejects.toMatchObject({
      status: 404,
    });
  });
});

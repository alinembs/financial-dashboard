import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { createDb, type FinanceDB } from "../db";
import type { FinancialPeaceSettings, SavingsGoal } from "../types";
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
  while (opened.length > 0) {
    const db = opened.pop()!;
    await db.delete();
  }
});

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

describe("reserva de emergência vinculada a uma meta", () => {
  it("meta marcada sugere a reserva e sai do patrimônio", async () => {
    const db = newDb();
    const reserva = goal({ name: "Reserva", current_amount_cents: 300000 });
    const outra = goal({ name: "Viagem", current_amount_cents: 150000 });
    await db.savings_goals.bulkAdd([reserva, outra]);

    const view = await saveFinancialPeace(db, { reserva_meta_id: reserva.id }, TODAY);

    expect(view.settings.reserva_meta_id).toBe(reserva.id);
    expect(view.sugestoes.reservaEmergenciaAtualCents).toBe(300000);
    expect(view.sugestoes.reservaMeta).toEqual({ id: reserva.id, name: "Reserva" });
    expect(view.sugestoes.patrimonioInvestidoCents).toBe(150000);
    expect(view.efetivo.reservaEmergenciaAtualCents).toEqual({
      valorCents: 300000,
      origem: "sugerido",
    });
    expect(view.efetivo.patrimonioInvestidoAtualCents).toEqual({
      valorCents: 150000,
      origem: "sugerido",
    });
  });

  it("meta completed também serve de reserva", async () => {
    const db = newDb();
    const reserva = goal({
      name: "Reserva concluída",
      status: "completed",
      current_amount_cents: 500000,
    });
    const ativa = goal({ name: "Outra", current_amount_cents: 100000 });
    await db.savings_goals.bulkAdd([reserva, ativa]);

    const view = await saveFinancialPeace(db, { reserva_meta_id: reserva.id }, TODAY);

    expect(view.sugestoes.reservaEmergenciaAtualCents).toBe(500000);
    expect(view.sugestoes.reservaMeta).toEqual({
      id: reserva.id,
      name: "Reserva concluída",
    });
    expect(view.sugestoes.patrimonioInvestidoCents).toBe(100000);
  });

  it("override manual vence a sugestão e null volta para a sugestão", async () => {
    const db = newDb();
    const reserva = goal({ name: "Reserva", current_amount_cents: 300000 });
    await db.savings_goals.add(reserva);

    const manual = await saveFinancialPeace(
      db,
      { reserva_meta_id: reserva.id, reserva_emergencia_atual_cents: 99900 },
      TODAY,
    );
    expect(manual.efetivo.reservaEmergenciaAtualCents).toEqual({
      valorCents: 99900,
      origem: "manual",
    });

    const reset = await saveFinancialPeace(
      db,
      { reserva_emergencia_atual_cents: null },
      TODAY,
    );
    expect(reset.efetivo.reservaEmergenciaAtualCents).toEqual({
      valorCents: 300000,
      origem: "sugerido",
    });
  });

  it("sem meta e sem override a reserva fica vazia (0 no cálculo)", async () => {
    const db = newDb();
    const view = await getFinancialPeace(db, TODAY);

    expect(view.sugestoes.reservaEmergenciaAtualCents).toBeNull();
    expect(view.sugestoes.reservaMeta).toBeNull();
    expect(view.efetivo.reservaEmergenciaAtualCents).toEqual({
      valorCents: null,
      origem: "vazio",
    });
  });

  it("desmarcar com null restaura o patrimônio", async () => {
    const db = newDb();
    const reserva = goal({ name: "Reserva", current_amount_cents: 300000 });
    const outra = goal({ name: "Viagem", current_amount_cents: 150000 });
    await db.savings_goals.bulkAdd([reserva, outra]);

    await saveFinancialPeace(db, { reserva_meta_id: reserva.id }, TODAY);
    const unmarked = await saveFinancialPeace(db, { reserva_meta_id: null }, TODAY);

    expect(unmarked.settings.reserva_meta_id).toBeNull();
    expect(unmarked.sugestoes.reservaEmergenciaAtualCents).toBeNull();
    expect(unmarked.sugestoes.reservaMeta).toBeNull();
    expect(unmarked.sugestoes.patrimonioInvestidoCents).toBe(450000);
    expect(unmarked.efetivo.reservaEmergenciaAtualCents).toEqual({
      valorCents: null,
      origem: "vazio",
    });
  });

  it("chave ausente mantém a meta salva", async () => {
    const db = newDb();
    const reserva = goal({ name: "Reserva", current_amount_cents: 300000 });
    await db.savings_goals.add(reserva);

    await saveFinancialPeace(db, { reserva_meta_id: reserva.id }, TODAY);
    const view = await saveFinancialPeace(db, { receita_mensal_cents: 500000 }, TODAY);

    expect(view.settings.reserva_meta_id).toBe(reserva.id);
    expect(view.sugestoes.reservaMeta).toEqual({ id: reserva.id, name: "Reserva" });
  });

  it("id inexistente e meta cancelled retornam 400", async () => {
    const db = newDb();
    const cancelled = goal({ name: "Cancelada", status: "cancelled" });
    await db.savings_goals.add(cancelled);

    await expect(
      saveFinancialPeace(db, { reserva_meta_id: uid() }, TODAY),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      saveFinancialPeace(db, { reserva_meta_id: cancelled.id }, TODAY),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("meta marcada apagada não erra e volta à soma das active", async () => {
    const db = newDb();
    const reserva = goal({ name: "Reserva", current_amount_cents: 300000 });
    const outra = goal({ name: "Viagem", current_amount_cents: 150000 });
    await db.savings_goals.bulkAdd([reserva, outra]);
    await saveFinancialPeace(db, { reserva_meta_id: reserva.id }, TODAY);

    await db.savings_goals.delete(reserva.id);
    const view = await getFinancialPeace(db, TODAY);

    expect(view.sugestoes.reservaEmergenciaAtualCents).toBeNull();
    expect(view.sugestoes.reservaMeta).toBeNull();
    expect(view.sugestoes.patrimonioInvestidoCents).toBe(150000);
  });

  it("linha antiga sem reserva_meta_id é lida como null", async () => {
    const db = newDb();
    const legacy: Omit<FinancialPeaceSettings, "reserva_meta_id"> = {
      id: "default",
      receita_mensal_cents: 500000,
      gastos_fixos_sem_financiamento_cents: null,
      parcela_financiamento_cents: null,
      investimento_mensal_atual_cents: null,
      reserva_emergencia_atual_cents: null,
      patrimonio_investido_atual_cents: null,
      updated_at: TS,
    };
    await db.financial_peace.put(legacy as FinancialPeaceSettings);

    const view = await getFinancialPeace(db, TODAY);
    expect(view.settings.reserva_meta_id).toBeNull();
    expect(view.settings.receita_mensal_cents).toBe(500000);
  });

  it("metasDisponiveis filtra active/completed e ordena por nome", async () => {
    const db = newDb();
    await db.savings_goals.bulkAdd([
      goal({ name: "Zebra", status: "active", current_amount_cents: 300 }),
      goal({ name: "Alface", status: "completed", current_amount_cents: 100 }),
      goal({ name: "Cancelada", status: "cancelled", current_amount_cents: 200 }),
      goal({ name: "Meio", status: "active", current_amount_cents: 400 }),
    ]);

    const view = await getFinancialPeace(db, TODAY);

    expect(view.metasDisponiveis).toHaveLength(3);
    expect(
      view.metasDisponiveis.map(({ name, current_amount_cents, status }) => ({
        name,
        current_amount_cents,
        status,
      })),
    ).toEqual([
      { name: "Alface", current_amount_cents: 100, status: "completed" },
      { name: "Meio", current_amount_cents: 400, status: "active" },
      { name: "Zebra", current_amount_cents: 300, status: "active" },
    ]);
  });
});

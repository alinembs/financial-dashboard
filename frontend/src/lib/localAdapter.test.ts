import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { FinanceDB } from "@/data/db";
import { createLocalApi, ensureLocalReady } from "./localAdapter";

const dbs: FinanceDB[] = [];
function newApi() {
  const db = new FinanceDB(`test-adapter-${crypto.randomUUID()}`);
  dbs.push(db);
  return { db, api: createLocalApi(db) };
}

afterEach(async () => {
  while (dbs.length) {
    const db = dbs.pop()!;
    db.close();
    await db.delete();
  }
});

describe("localAdapter", () => {
  it("semeia padrões no primeiro uso e roteia cartões, transações, faturas e dashboard", async () => {
    const { api } = newApi();

    const cats = await api.get<Array<{ id: string; name: string }>>("/categories");
    expect(cats.data.length).toBeGreaterThan(0);

    const card = await api.post<{ id: string; closing_day: number; due_day: number }>(
      "/payment-methods",
      { name: "Inter", type: "credit_card", closing_day: 25, due_day: 5, credit_limit: 5000 },
    );
    expect(card.data.closing_day).toBe(25);

    await api.post("/transactions", {
      type: "single",
      description: "Compra",
      amount: 120,
      date: "2026-03-20",
      payment_method_id: card.data.id,
      category_id: cats.data[0].id,
    });

    const invoices = await api.get<Array<{ id: string; ref_month: string; total: number; is_paid: boolean }>>(
      "/invoices",
      { params: { payment_method_id: card.data.id } },
    );
    expect(invoices.data).toHaveLength(1);
    expect(invoices.data[0]).toMatchObject({ ref_month: "2026-04", total: 120, is_paid: false });

    const paid = await api.post<{ is_paid: boolean }>(`/invoices/${invoices.data[0].id}/pay`);
    expect(paid.data.is_paid).toBe(true);

    const summaryApr = await api.get<{ total_spent: number }>("/dashboard/summary", {
      params: { month: "2026-04" },
    });
    expect(summaryApr.data.total_spent).toBe(120);

    const summaryMar = await api.get<{ total_spent: number }>("/dashboard/summary", {
      params: { month: "2026-03" },
    });
    expect(summaryMar.data.total_spent).toBe(0);
  });

  it("GET/PUT /financial-peace devolve a view e aplica override parcial", async () => {
    const { api } = newApi();

    const initial = await api.get<{
      settings: { receita_mensal_cents: number | null };
      resultado: unknown;
    }>("/financial-peace");
    expect(initial.status).toBe(200);
    expect(initial.data.settings.receita_mensal_cents).toBeNull();
    expect(initial.data.resultado).toBeNull();

    const saved = await api.put<{
      settings: { receita_mensal_cents: number | null };
      efetivo: { receitaMensalCents: { valorCents: number | null; origem: string } };
      resultado: { recomendacoes: { tetoGastosFixosCents: number } } | null;
    }>("/financial-peace", { receita_mensal_cents: 500000 });
    expect(saved.status).toBe(200);
    expect(saved.data.settings.receita_mensal_cents).toBe(500000);
    expect(saved.data.efetivo.receitaMensalCents).toEqual({
      valorCents: 500000,
      origem: "manual",
    });
    expect(saved.data.resultado?.recomendacoes.tetoGastosFixosCents).toBe(250000);

    const cleared = await api.put<{ resultado: unknown }>("/financial-peace", {
      receita_mensal_cents: null,
    });
    expect(cleared.data.resultado).toBeNull();
  });

  it("PUT /financial-peace aceita reserva_meta_id e sugere a reserva", async () => {
    const { db, api } = newApi();
    const goalId = crypto.randomUUID();
    await db.savings_goals.add({
      id: goalId,
      name: "Reserva",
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
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    });

    const saved = await api.put<{
      settings: { reserva_meta_id: string | null };
      sugestoes: { reservaMeta: { id: string; name: string } | null };
      efetivo: { reservaEmergenciaAtualCents: { valorCents: number | null; origem: string } };
    }>("/financial-peace", { reserva_meta_id: goalId });

    expect(saved.status).toBe(200);
    expect(saved.data.settings.reserva_meta_id).toBe(goalId);
    expect(saved.data.sugestoes.reservaMeta).toEqual({ id: goalId, name: "Reserva" });
    expect(saved.data.efetivo.reservaEmergenciaAtualCents).toEqual({
      valorCents: 250000,
      origem: "sugerido",
    });
  });

  it("PUT /financial-peace rejeita valor inválido com 400", async () => {
    const { api } = newApi();
    await expect(
      api.put("/financial-peace", { receita_mensal_cents: -1 }),
    ).rejects.toMatchObject({ response: { status: 400 } });
  });

  it("traduz RepoError para erro compatível com Axios (err.response.status)", async () => {
    const { api } = newApi();
    await expect(api.get("/invoices/nao-existe")).rejects.toMatchObject({
      response: { status: 404 },
    });
  });
});

describe("semeadura única das formas de pagamento", () => {
  it("banco com métodos e sem marca (instalação antiga) não ganha duplicatas e passa a ter a marca", async () => {
    const { db } = newApi();
    await db.payment_methods.add({
      id: crypto.randomUUID(),
      name: "Cartão antigo",
      type: "credit_card",
      color: null,
      is_default: false,
      closing_day: 5,
      due_day: 12,
      credit_limit_cents: null,
      created_at: "2025-01-01T00:00:00.000Z",
    });

    await ensureLocalReady(db);

    const rows = await db.payment_methods.toArray();
    expect(rows.map((r) => r.name)).toEqual(["Cartão antigo"]);
    expect(await db.meta.get("seed.payment_methods")).toBeTruthy();
  });

  it("não recria Pix/Débito/Dinheiro depois de excluídos", async () => {
    const { db, api } = newApi();

    const seeded = await api.get<Array<{ id: string; name: string }>>("/payment-methods");
    expect(seeded.data.map((p) => p.name).sort()).toEqual(["Dinheiro", "Débito", "Pix"]);

    for (const pm of seeded.data) await api.delete(`/payment-methods/${pm.id}`);
    expect((await api.get("/payment-methods")).data).toHaveLength(0);

    await ensureLocalReady(db);
    expect((await api.get("/payment-methods")).data).toHaveLength(0);
  });
});

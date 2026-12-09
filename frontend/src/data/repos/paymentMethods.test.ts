import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { createDb, type FinanceDB } from "../db";
import type { PaymentMethod } from "../types";
import { createTransaction } from "./transactions";
import { payInvoice } from "./invoices";
import {
  createPaymentMethod,
  deletePaymentMethod,
  listPaymentMethods,
  updatePaymentMethod,
} from "./paymentMethods";

const uid = () => crypto.randomUUID();
const TS = "2026-01-01T00:00:00.000Z";

const opened: FinanceDB[] = [];

function newDb(): FinanceDB {
  const db = createDb(`financial-dashboard-repos-pm-${uid()}`);
  opened.push(db);
  return db;
}

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()!.delete();
  }
});

async function card(db: FinanceDB, closingDay = 5, dueDay = 12) {
  return createPaymentMethod(db, {
    name: "Cartão",
    type: "credit_card",
    closing_day: closingDay,
    due_day: dueDay,
  });
}

describe("createPaymentMethod", () => {
  it("exige closing_day e due_day quando type = 'credit_card'", async () => {
    const db = newDb();

    await expect(
      createPaymentMethod(db, { name: "Cartão", type: "credit_card" }),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      createPaymentMethod(db, {
        name: "Cartão",
        type: "credit_card",
        closing_day: 0,
        due_day: 12,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("guarda o limite em centavos e devolve em reais", async () => {
    const db = newDb();

    const row = await createPaymentMethod(db, {
      name: "Cartão",
      type: "credit_card",
      closing_day: 5,
      due_day: 12,
      credit_limit: "5000.50",
    });

    expect(row).toMatchObject({
      name: "Cartão",
      type: "credit_card",
      closing_day: 5,
      due_day: 12,
      credit_limit: 5000.5,
      is_default: false,
    });
    expect((await db.payment_methods.get(row.id))?.credit_limit_cents).toBe(500050);

    const pix = await createPaymentMethod(db, { name: "Pix", type: "pix" });
    expect(pix).toMatchObject({ closing_day: null, due_day: null, credit_limit: null });
  });
});

describe("listPaymentMethods", () => {
  it("ordena por is_default DESC, name", async () => {
    const db = newDb();

    await db.payment_methods.add({
      id: uid(),
      name: "Zeta",
      type: "pix",
      color: null,
      is_default: true,
      closing_day: null,
      due_day: null,
      credit_limit_cents: null,
      created_at: TS,
    } satisfies PaymentMethod);
    await createPaymentMethod(db, { name: "Beta", type: "pix" });
    await createPaymentMethod(db, { name: "Alfa", type: "pix" });

    const rows = await listPaymentMethods(db);
    expect(rows.map((row) => row.name)).toEqual(["Zeta", "Alfa", "Beta"]);
  });
});

describe("updatePaymentMethod", () => {
  it("404 quando não existe e atualiza forma padrão mantendo is_default", async () => {
    const db = newDb();

    await expect(updatePaymentMethod(db, uid(), { name: "x" })).rejects.toMatchObject({
      status: 404,
    });

    const id = uid();
    await db.payment_methods.add({
      id,
      name: "Dinheiro",
      type: "cash",
      color: null,
      is_default: true,
      closing_day: null,
      due_day: null,
      credit_limit_cents: null,
      created_at: TS,
    });
    await createPaymentMethod(db, { name: "Abacate", type: "pix" });

    const row = await updatePaymentMethod(db, id, { name: "Espécie" });
    expect(row).toMatchObject({ name: "Espécie", is_default: true });

    // ordenação is_default DESC, name continua valendo
    const rows = await listPaymentMethods(db);
    expect(rows.map((r) => r.name)).toEqual(["Espécie", "Abacate"]);
    expect((await db.payment_methods.get(id))?.is_default).toBe(true);
  });

  it("ao mudar closing_day move só transações de faturas não pagas", async () => {
    const db = newDb();
    const pm = await card(db, 5, 12);

    const first = await createTransaction(db, {
      type: "single",
      description: "Em 03/03",
      amount: 100,
      date: "2026-03-03",
      payment_method_id: pm.id,
    });
    const second = await createTransaction(db, {
      type: "single",
      description: "Em 01/04",
      amount: 200,
      date: "2026-04-01",
      payment_method_id: pm.id,
    });
    if ("installments" in first || "installments" in second) throw new Error("não é parcela");

    const marchInvoice = (await db.invoices
      .where("[payment_method_id+ref_month]")
      .equals([pm.id, "2026-03"])
      .first())!;
    await payInvoice(db, marchInvoice.id);

    await updatePaymentMethod(db, pm.id, { closing_day: 28 });

    // paga: não muda
    expect(await db.transactions.get(first.id)).toMatchObject({
      invoice_id: marchInvoice.id,
      due_date: "2026-03-12",
    });
    expect(await db.invoices.get(marchInvoice.id)).toMatchObject({
      closing_date: "2026-03-05",
      due_date: "2026-03-12",
      is_paid: true,
    });

    // não paga: acompanha o ciclo novo (01/04 cai na fatura de maio)
    const mayInvoice = await db.invoices
      .where("[payment_method_id+ref_month]")
      .equals([pm.id, "2026-05"])
      .first();
    expect(mayInvoice).toMatchObject({
      closing_date: "2026-04-28",
      due_date: "2026-05-12",
    });
    expect(await db.transactions.get(second.id)).toMatchObject({
      invoice_id: mayInvoice!.id,
      due_date: "2026-05-12",
    });

    // fatura de abril ficou vazia e foi removida
    expect(
      await db.invoices.where("[payment_method_id+ref_month]").equals([pm.id, "2026-04"]).first(),
    ).toBeUndefined();
    expect(await db.invoices.count()).toBe(2);
  });
  it("rejeita trocar credit_card para outro tipo quando há transações vinculadas (409)", async () => {
    const db = newDb();
    const pm = await card(db);
    await createTransaction(db, {
      type: "single",
      description: "Compra",
      amount: 50,
      date: "2026-03-04",
      payment_method_id: pm.id,
    });

    await expect(updatePaymentMethod(db, pm.id, { type: "debit" })).rejects.toMatchObject({
      status: 409,
    });
    expect((await db.payment_methods.get(pm.id))?.type).toBe("credit_card");
  });

  it("ao mudar outro tipo para credit_card atribui fatura às transações existentes", async () => {
    const db = newDb();
    const pm = await createPaymentMethod(db, { name: "Conta", type: "debit" });
    const tx = await createTransaction(db, {
      type: "single",
      description: "Compra débito",
      amount: 80,
      date: "2026-03-04",
      payment_method_id: pm.id,
    });
    if ("installments" in tx) throw new Error("não é parcela");
    expect(tx.invoice_id).toBeNull();

    await updatePaymentMethod(db, pm.id, {
      type: "credit_card",
      closing_day: 10,
      due_day: 20,
    });

    const updated = await db.transactions.get(tx.id);
    expect(updated?.invoice_id).toBeTruthy();
    expect(updated?.due_date).toBe("2026-03-20");
  });
});

describe("deletePaymentMethod", () => {
  it("exclui uma forma padrão sem transações", async () => {
    const db = newDb();
    const id = uid();
    await db.payment_methods.add({
      id,
      name: "Dinheiro",
      type: "cash",
      color: null,
      is_default: true,
      closing_day: null,
      due_day: null,
      credit_limit_cents: null,
      created_at: TS,
    });

    await deletePaymentMethod(db, id);

    expect(await db.payment_methods.count()).toBe(0);
  });

  it("rejeita com 409 quando a forma padrão tem transações vinculadas", async () => {
    const db = newDb();
    const id = uid();
    await db.payment_methods.add({
      id,
      name: "Pix",
      type: "pix",
      color: null,
      is_default: true,
      closing_day: null,
      due_day: null,
      credit_limit_cents: null,
      created_at: TS,
    });
    await createTransaction(db, {
      type: "single",
      description: "Compra",
      amount: 10,
      date: "2026-03-04",
      payment_method_id: id,
    });

    await expect(deletePaymentMethod(db, id)).rejects.toMatchObject({ status: 409 });
    expect(await db.payment_methods.count()).toBe(1);
  });

  it("rejeita com 409 quando há transações vinculadas e não altera nada", async () => {
    const db = newDb();
    const pm = await card(db);
    const tx = await createTransaction(db, {
      type: "single",
      description: "Compra",
      amount: 10,
      date: "2026-03-04",
      payment_method_id: pm.id,
    });
    if ("installments" in tx) throw new Error("não é parcela");

    await expect(deletePaymentMethod(db, pm.id)).rejects.toMatchObject({ status: 409 });

    expect(await db.payment_methods.count()).toBe(1);
    expect(await db.invoices.count()).toBe(1);
    expect((await db.transactions.get(tx.id))?.payment_method_id).toBe(pm.id);
  });

  it("exclui forma de pagamento sem transações", async () => {
    const db = newDb();
    const pm = await card(db);

    await deletePaymentMethod(db, pm.id);

    expect(await db.payment_methods.count()).toBe(0);
    expect(await db.invoices.count()).toBe(0);
  });
});

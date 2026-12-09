import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { createDb, type FinanceDB } from "../db";
import { addMonthsToYearMonth, todayLocal, yearMonthOf } from "../../domain/shared";
import { createPaymentMethod } from "./paymentMethods";
import { createTransaction, type InstallmentCreation, type TransactionApi } from "./transactions";
import {
  ensureInvoice,
  getInvoice,
  listInvoices,
  payInvoice,
  recalculateOpenInvoices,
  unpayInvoice,
} from "./invoices";

const uid = () => crypto.randomUUID();

const opened: FinanceDB[] = [];

function newDb(): FinanceDB {
  const db = createDb(`financial-dashboard-repos-inv-${uid()}`);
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

function asSingle(result: TransactionApi | InstallmentCreation): TransactionApi {
  if ("installments" in result) throw new Error("esperava uma única transação");
  return result;
}

describe("ensureInvoice", () => {
  it("cria uma vez e reutiliza a fatura do mesmo payment_method_id+ref_month", async () => {
    const db = newDb();
    const pm = await card(db);

    const first = await ensureInvoice(db, pm.id, "2026-04");
    const again = await ensureInvoice(db, pm.id, "2026-04");

    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({
      ref_month: "2026-04",
      closing_date: "2026-04-05",
      due_date: "2026-04-12",
      is_paid: false,
      paid_at: null,
    });
    expect(await db.invoices.count()).toBe(1);
  });

  it("rejeita ref_month inválido e forma de pagamento sem ciclo", async () => {
    const db = newDb();
    const pm = await card(db);
    const pix = await createPaymentMethod(db, { name: "Pix", type: "pix" });

    await expect(ensureInvoice(db, pm.id, "2026-13")).rejects.toMatchObject({ status: 400 });
    await expect(ensureInvoice(db, pix.id, "2026-04")).rejects.toMatchObject({ status: 400 });
    await expect(ensureInvoice(db, uid(), "2026-04")).rejects.toMatchObject({ status: 404 });
  });
});

describe("listInvoices", () => {
  it("devolve total, quantidade de itens e status", async () => {
    const db = newDb();
    const pm = await card(db);
    const currentMonth = yearMonthOf(todayLocal());

    const past = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "Compra antiga",
        amount: 40,
        date: "2020-03-04",
        payment_method_id: pm.id,
      }),
    );
    const futureMonth = addMonthsToYearMonth(currentMonth, 3);
    const future = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "Compra futura",
        amount: 25.5,
        date: `${futureMonth}-10`,
        payment_method_id: pm.id,
      }),
    );

    const all = await listInvoices(db);
    expect(all).toHaveLength(2);
    // ref_month DESC
    expect(all[0].id).toBe(future.invoice_id);
    expect(all[0]).toMatchObject({ total: 25.5, items_count: 1, status: "aberta" });
    expect(all[1].id).toBe(past.invoice_id);
    expect(all[1]).toMatchObject({ ref_month: "2020-03", total: 40, status: "fechada" });
    expect(typeof all[1].total).toBe("number");

    await payInvoice(db, all[1].id);
    expect((await listInvoices(db, { month: "2020-03" }))[0]).toMatchObject({
      is_paid: true,
      status: "paga",
    });
    expect(await listInvoices(db, { paymentMethodId: pm.id })).toHaveLength(2);
    expect(await listInvoices(db, { month: "2019-01" })).toHaveLength(0);
  });

  it("soma várias transações da mesma fatura", async () => {
    const db = newDb();
    const pm = await card(db);

    await createTransaction(db, {
      type: "installment",
      description: "Notebook",
      amount: 100,
      date: "2026-03-10",
      installments_count: 3,
      payment_method_id: pm.id,
    });
    await createTransaction(db, {
      type: "single",
      description: "Capa",
      amount: 9.99,
      date: "2026-04-02",
      payment_method_id: pm.id,
    });

    const april = (await listInvoices(db, { month: "2026-04" }))[0];
    expect(april).toMatchObject({ total: 43.32, items_count: 2 });
  });
});

describe("getInvoice", () => {
  it("devolve a fatura com as transações", async () => {
    const db = newDb();
    const pm = await card(db);
    const tx = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "Compra",
        amount: "12.34",
        date: "2026-03-04",
        payment_method_id: pm.id,
      }),
    );

    const invoice = await getInvoice(db, tx.invoice_id!);
    expect(invoice).toMatchObject({
      ref_month: "2026-03",
      total: 12.34,
      items_count: 1,
      status: "fechada",
    });
    expect(invoice.transactions).toHaveLength(1);
    expect(invoice.transactions[0]).toMatchObject({
      id: tx.id,
      amount: 12.34,
      due_date: "2026-03-12",
    });

    await expect(getInvoice(db, uid())).rejects.toMatchObject({ status: 404 });
  });
});

describe("payInvoice / unpayInvoice", () => {
  it("marca e desmarca a fatura e todas as transações", async () => {
    const db = newDb();
    const pm = await card(db);
    const tx = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "Compra",
        amount: 10,
        date: "2026-03-04",
        payment_method_id: pm.id,
      }),
    );

    const paid = await payInvoice(db, tx.invoice_id!);
    expect(paid).toMatchObject({ is_paid: true, status: "paga" });
    expect(paid.paid_at).toEqual(expect.any(String));
    expect((await db.transactions.get(tx.id))!.is_paid).toBe(true);

    const unpaid = await unpayInvoice(db, tx.invoice_id!);
    expect(unpaid).toMatchObject({ is_paid: false, paid_at: null, status: "fechada" });
    expect((await db.transactions.get(tx.id))!.is_paid).toBe(false);
  });
});

describe("breakdown e cartão no resumo", () => {
  it("preenche nome/cor do cartão e soma os subtotais em centavos (0,1 + 0,2)", async () => {
    const db = newDb();
    const pm = await createPaymentMethod(db, {
      name: "Cartão Bronze",
      type: "credit_card",
      color: "#112233",
      closing_day: 5,
      due_day: 12,
    });

    for (const [description, amount, date] of [
      ["Café", 0.1, "2026-01-03"],
      ["Pão", 0.2, "2026-01-04"],
    ] as const) {
      await createTransaction(db, {
        type: "single",
        description,
        amount,
        date,
        payment_method_id: pm.id,
      });
    }

    const [january] = await listInvoices(db, { month: "2026-01" });

    expect(january).toMatchObject({
      payment_method_name: "Cartão Bronze",
      payment_method_color: "#112233",
      total: 0.3,
      items_count: 2,
      breakdown: {
        single: { total: 0.3, count: 2 },
        installment: { total: 0, count: 0 },
        subscription: { total: 0, count: 0 },
      },
    });

    const { single, installment, subscription } = january.breakdown;
    expect(single.total + installment.total + subscription.total).toBe(january.total);
    expect(single.count + installment.count + subscription.count).toBe(january.items_count);
  });

  it("separa avulso, parcelamento e assinatura nas faturas certas", async () => {
    const db = newDb();
    const pm = await card(db);

    await createTransaction(db, {
      type: "single",
      description: "Mercado",
      amount: 10,
      date: "2026-02-03",
      payment_method_id: pm.id,
    });
    await createTransaction(db, {
      type: "installment",
      description: "Geladeira",
      amount: 90,
      date: "2026-02-03",
      installments_count: 3,
      payment_method_id: pm.id,
    });
    await createTransaction(db, {
      type: "subscription",
      description: "Streaming",
      amount: 5,
      date: "2026-02-03",
      payment_method_id: pm.id,
    });

    const byMonth = new Map(
      (await listInvoices(db, { paymentMethodId: pm.id })).map((i) => [i.ref_month, i]),
    );

    // Fevereiro: avulso + 1ª parcela + 1ª assinatura.
    expect(byMonth.get("2026-02")).toMatchObject({
      total: 45,
      items_count: 3,
      breakdown: {
        single: { total: 10, count: 1 },
        installment: { total: 30, count: 1 },
        subscription: { total: 5, count: 1 },
      },
    });
    // Março e abril: parcela + assinatura; o parcelamento acaba em abril.
    expect(byMonth.get("2026-03")).toMatchObject({
      total: 35,
      items_count: 2,
      breakdown: {
        single: { total: 0, count: 0 },
        installment: { total: 30, count: 1 },
        subscription: { total: 5, count: 1 },
      },
    });
    expect(byMonth.get("2026-04")).toMatchObject({
      total: 35,
      items_count: 2,
      breakdown: {
        single: { total: 0, count: 0 },
        installment: { total: 30, count: 1 },
        subscription: { total: 5, count: 1 },
      },
    });
    expect(byMonth.get("2026-05")?.breakdown.installment).toMatchObject({ total: 0, count: 0 });

    // Detalhe: parcela com x/y e assinatura com o tipo certo.
    const february = byMonth.get("2026-02")!;
    const detail = await getInvoice(db, february.id);
    expect(detail.breakdown).toEqual(february.breakdown);

    const parcel = detail.transactions.find((t) => t.type === "installment")!;
    expect(parcel).toMatchObject({ installment_number: 1, installment_total: 3, amount: 30 });
    const subscription = detail.transactions.find((t) => t.type === "subscription")!;
    expect(subscription).toMatchObject({ description: "Streaming", amount: 5 });
  });
});

describe("recalculateOpenInvoices", () => {
  it("acompanha o novo ciclo só nas faturas não pagas e remove as vazias", async () => {
    const db = newDb();
    const pm = await card(db, 5, 12);

    const march = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "03/03",
        amount: 10,
        date: "2026-03-03",
        payment_method_id: pm.id,
      }),
    );
    const april = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "01/04",
        amount: 20,
        date: "2026-04-01",
        payment_method_id: pm.id,
      }),
    );
    const paidInvoice = (await db.invoices.get(march.invoice_id!))!;
    await payInvoice(db, paidInvoice.id);

    await db.payment_methods.update(pm.id, { closing_day: 28 });
    await recalculateOpenInvoices(db, pm.id);

    // fatura paga intacta
    expect(await db.invoices.get(paidInvoice.id)).toMatchObject({
      ref_month: "2026-03",
      closing_date: "2026-03-05",
      due_date: "2026-03-12",
      is_paid: true,
    });
    expect((await db.transactions.get(march.id))!.invoice_id).toBe(paidInvoice.id);

    // transação não paga segue o ciclo novo (01/04 -> fatura de maio)
    const may = await db.invoices
      .where("[payment_method_id+ref_month]")
      .equals([pm.id, "2026-05"])
      .first();
    expect(may).toMatchObject({ closing_date: "2026-04-28", due_date: "2026-05-12" });
    expect(await db.transactions.get(april.id)).toMatchObject({
      invoice_id: may!.id,
      due_date: "2026-05-12",
    });

    // faturas abertas vazias removidas
    const remaining = (await listInvoices(db, { paymentMethodId: pm.id })).map((i) => i.ref_month);
    expect(remaining.sort()).toEqual(["2026-03", "2026-05"]);
  });

  it("devolve 400 quando a forma de pagamento não tem ciclo", async () => {
    const db = newDb();
    const pix = await createPaymentMethod(db, { name: "Pix", type: "pix" });
    await expect(recalculateOpenInvoices(db, pix.id)).rejects.toMatchObject({ status: 400 });
  });
});

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { createDb, type FinanceDB } from "../db";
import type { Category } from "../types";
import { addMonthsToYearMonth, todayLocal, yearMonthOf } from "../../domain/shared";
import { payInvoice } from "./invoices";
import { createPaymentMethod } from "./paymentMethods";
import {
  createTransaction,
  deleteInstallmentGroup,
  deleteTransaction,
  ensureSubscriptionOccurrences,
  getInstallmentsByMonth,
  listTransactions,
  updateTransaction,
  type InstallmentCreation,
  type TransactionApi,
} from "./transactions";

const uid = () => crypto.randomUUID();
const TS = "2026-01-01T00:00:00.000Z";

const opened: FinanceDB[] = [];

function newDb(): FinanceDB {
  const db = createDb(`financial-dashboard-repos-tx-${uid()}`);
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

async function pix(db: FinanceDB) {
  return createPaymentMethod(db, { name: "Pix", type: "pix" });
}

function asSingle(result: TransactionApi | InstallmentCreation): TransactionApi {
  if ("installments" in result) throw new Error("esperava uma única transação");
  return result;
}

async function invoiceIdFor(db: FinanceDB, paymentMethodId: string, refMonth: string) {
  const invoice = await db.invoices
    .where("[payment_method_id+ref_month]")
    .equals([paymentMethodId, refMonth])
    .first();
  return invoice?.id ?? null;
}

describe("createTransaction — cartão de crédito", () => {
  it("aloca cada compra na fatura do ciclo (fechamento 5 / vencimento 12)", async () => {
    const db = newDb();
    const pm = await card(db);

    const onFifth = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "Compra 05/03",
        amount: 100,
        date: "2026-03-05",
        payment_method_id: pm.id,
      }),
    );
    const onFourth = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "Compra 04/03",
        amount: 50.5,
        date: "2026-03-04",
        payment_method_id: pm.id,
      }),
    );

    // 05/03 (dia do fechamento) cai na fatura de abril; 04/03 na de março.
    expect(onFifth.invoice_id).toBe(await invoiceIdFor(db, pm.id, "2026-04"));
    expect(onFifth.due_date).toBe("2026-04-12");
    expect(onFourth.invoice_id).toBe(await invoiceIdFor(db, pm.id, "2026-03"));
    expect(onFourth.due_date).toBe("2026-03-12");

    const april = await db.invoices.get(onFifth.invoice_id!);
    expect(april).toMatchObject({
      closing_date: "2026-04-05",
      due_date: "2026-04-12",
      ref_month: "2026-04",
    });
    // valor em reais number
    expect(onFourth.amount).toBe(50.5);
    expect((await db.transactions.get(onFourth.id))!.amount_cents).toBe(5050);
  });

  it("parcelado 3x de 100,00 no cartão gera 3 faturas com 33,33/33,33/33,34", async () => {
    const db = newDb();
    const pm = await card(db);

    const result = (await createTransaction(db, {
      type: "installment",
      description: "Notebook",
      amount: 100,
      date: "2026-03-10",
      installments_count: 3,
      payment_method_id: pm.id,
    })) as InstallmentCreation;

    expect(result.installment_group_id).toBeTruthy();
    expect(result.installments.map((row) => row.amount)).toEqual([33.33, 33.33, 33.34]);
    expect(result.installments.map((row) => row.description)).toEqual([
      "Notebook (1/3)",
      "Notebook (2/3)",
      "Notebook (3/3)",
    ]);

    const stored = await db.transactions
      .where("installment_group_id")
      .equals(result.installment_group_id)
      .toArray();
    expect(stored.reduce((sum, row) => sum + row.amount_cents, 0)).toBe(10000);

    // parcelas consecutivas: abril, maio, junho
    const refMonths = await db.invoices
      .where("payment_method_id")
      .equals(pm.id)
      .toArray()
      .then((rows) => rows.map((row) => row.ref_month).sort());
    expect(refMonths).toEqual(["2026-04", "2026-05", "2026-06"]);
    expect(result.installments.map((row) => row.due_date)).toEqual([
      "2026-04-12",
      "2026-05-12",
      "2026-06-12",
    ]);
  });
});

describe("createTransaction — fora do cartão", () => {
  it("pix mantém due_date = data + 5 dias e não cria fatura", async () => {
    const db = newDb();
    const pm = await pix(db);

    const result = (await createTransaction(db, {
      type: "installment",
      description: "Cadeira",
      amount: 100,
      date: "2026-03-10",
      installments_count: 3,
      payment_method_id: pm.id,
    })) as InstallmentCreation;

    expect(result.installments.map((row) => row.amount)).toEqual([33.33, 33.33, 33.34]);
    expect(result.installments.map((row) => row.date)).toEqual([
      "2026-03-10",
      "2026-04-10",
      "2026-05-10",
    ]);
    expect(result.installments.map((row) => row.due_date)).toEqual([
      "2026-03-15",
      "2026-04-15",
      "2026-05-15",
    ]);
    expect(result.installments.every((row) => row.invoice_id === null)).toBe(true);
    expect(await db.invoices.count()).toBe(0);
  });
});

describe("listTransactions / getInstallmentsByMonth", () => {
  it("filtra pelo mês da compra e devolve joins + valores em reais", async () => {
    const db = newDb();
    const pm = await pix(db);
    const category: Category = {
      id: uid(),
      name: "Casa",
      color: "#112233",
      icon: "home",
      is_default: false,
      created_at: TS,
    };
    await db.categories.add(category);

    await createTransaction(db, {
      type: "single",
      description: "Mercado",
      amount: "12.34",
      date: "2026-03-10",
      category_id: category.id,
      payment_method_id: pm.id,
    });
    await createTransaction(db, {
      type: "single",
      description: "Farmácia",
      amount: 5,
      date: "2026-03-20",
      payment_method_id: pm.id,
    });
    await createTransaction(db, {
      type: "single",
      description: "Fora do mês",
      amount: 7,
      date: "2026-04-01",
      payment_method_id: pm.id,
    });

    const march = await listTransactions(db, { month: "2026-03" });
    expect(march.map((row) => row.description)).toEqual(["Farmácia", "Mercado"]);
    expect(march[0].amount).toBe(5);
    expect(march[0].category_name).toBeNull();
    expect(march[1]).toMatchObject({
      amount: 12.34,
      category_name: "Casa",
      payment_method_name: "Pix",
      payment_method_type: "pix",
    });

    const onlyPix = await listTransactions(db, { payment_method_id: pm.id, type: "single" });
    expect(onlyPix).toHaveLength(3);
  });

  it("getInstallmentsByMonth devolve o formato do service", async () => {
    const db = newDb();
    const pm = await pix(db);
    await createTransaction(db, {
      type: "installment",
      description: "Sofá",
      amount: 90,
      date: "2026-03-10",
      installments_count: 3,
      payment_method_id: pm.id,
    });

    const rows = await getInstallmentsByMonth(db, "2026-03");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      description: "Sofá (1/3)",
      amount: 30,
      date: "2026-03-10",
      due_date: "2026-03-15",
      installment_number: 1,
      installment_total: 3,
      category: null,
      payment_method: { name: "Pix", type: "pix", color: null },
    });
    expect(Object.keys(rows[0])).toEqual([
      "id",
      "description",
      "amount",
      "date",
      "due_date",
      "is_paid",
      "installment_number",
      "installment_total",
      "installment_group_id",
      "category",
      "payment_method",
    ]);
  });
});

describe("fatura paga bloqueia alterações", () => {
  it("payInvoice marca todas as transações; update e delete devolvem 409", async () => {
    const db = newDb();
    const pm = await card(db);
    const a = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "A",
        amount: 10,
        date: "2026-03-04",
        payment_method_id: pm.id,
      }),
    );
    const b = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "B",
        amount: 20,
        date: "2026-03-02",
        payment_method_id: pm.id,
      }),
    );

    const invoice = (await db.invoices.get(a.invoice_id!))!;
    expect(await payInvoice(db, invoice.id)).toMatchObject({
      is_paid: true,
      status: "paga",
      total: 30,
      items_count: 2,
    });

    expect(await db.transactions.get(a.id)).toMatchObject({ is_paid: true });
    expect(await db.transactions.get(b.id)).toMatchObject({ is_paid: true });

    await expect(updateTransaction(db, a.id, { amount: 99 })).rejects.toMatchObject({
      status: 409,
    });
    await expect(deleteTransaction(db, a.id)).rejects.toMatchObject({ status: 409 });
    expect(await db.transactions.count()).toBe(2);
  });

  it("deleteInstallmentGroup devolve 409 se alguma parcela está em fatura paga", async () => {
    const db = newDb();
    const pm = await card(db);
    const result = (await createTransaction(db, {
      type: "installment",
      description: "TV",
      amount: 300,
      date: "2026-03-10",
      installments_count: 3,
      payment_method_id: pm.id,
    })) as InstallmentCreation;

    await payInvoice(db, result.installments[0].invoice_id!);

    await expect(deleteInstallmentGroup(db, result.installment_group_id)).rejects.toMatchObject({
      status: 409,
    });
    expect(await db.transactions.count()).toBe(3);
  });
});

describe("updateTransaction", () => {
  it("recalcula invoice_id/due_date quando muda a data de transação de cartão", async () => {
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

    const updated = await updateTransaction(db, tx.id, { date: "2026-03-05" });

    expect(updated.invoice_id).toBe(await invoiceIdFor(db, pm.id, "2026-04"));
    expect(updated.due_date).toBe("2026-04-12");
  });

  it("limpa invoice_id ao trocar para uma forma de pagamento sem ciclo", async () => {
    const db = newDb();
    const pm = await card(db);
    const pixPm = await pix(db);
    const tx = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "Compra",
        amount: 10,
        date: "2026-03-04",
        payment_method_id: pm.id,
      }),
    );

    const updated = await updateTransaction(db, tx.id, { payment_method_id: pixPm.id });

    expect(updated).toMatchObject({ invoice_id: null, payment_method_id: pixPm.id });
  });
});

describe("assinaturas", () => {
  const currentMonth = yearMonthOf(todayLocal());
  const firstDate = `${currentMonth}-01`;

  it("gera 13 ocorrências (mês atual + 12) sem duplicar", async () => {
    const db = newDb();
    const pm = await card(db);
    const tx = asSingle(
      await createTransaction(db, {
        type: "subscription",
        description: "Streaming",
        amount: 29.9,
        date: firstDate,
        payment_method_id: pm.id,
      }),
    );

    const groupId = tx.subscription_group_id!;
    const count = async () =>
      db.transactions.where("subscription_group_id").equals(groupId).count();

    expect(await count()).toBe(13);
    // cada ocorrência na sua fatura
    expect(await db.invoices.where("payment_method_id").equals(pm.id).count()).toBe(13);

    const until = addMonthsToYearMonth(currentMonth, 12);
    expect(await ensureSubscriptionOccurrences(db, until)).toBe(0);
    expect(await ensureSubscriptionOccurrences(db, until)).toBe(0);
    expect(await count()).toBe(13);
  });

  it("ensureSubscriptionOccurrences estende o grupo até o mês pedido", async () => {
    const db = newDb();
    const pm = await card(db);
    const tx = asSingle(
      await createTransaction(db, {
        type: "subscription",
        description: "Academia",
        amount: 100,
        date: firstDate,
        payment_method_id: pm.id,
      }),
    );

    const until = addMonthsToYearMonth(currentMonth, 24);
    expect(await ensureSubscriptionOccurrences(db, until)).toBe(12);
    expect(
      await db.transactions
        .where("subscription_group_id")
        .equals(tx.subscription_group_id!)
        .count(),
    ).toBe(25);
  });

  it("excluir com scope 'future' remove a ocorrência e as futuras e não recria ao estender", async () => {
    const db = newDb();
    const pm = await pix(db);
    await createTransaction(db, {
      type: "subscription",
      description: "Revista",
      amount: 20,
      date: firstDate,
      payment_method_id: pm.id,
    });

    const rows = await db.transactions.where("type").equals("subscription").toArray();
    rows.sort((a, b) => a.date.localeCompare(b.date));
    await deleteTransaction(db, rows[2].id, { scope: "future" });

    expect(await db.transactions.count()).toBe(2);
    const remaining = await db.transactions.toArray();
    expect(remaining.every((r) => r.subscription_end_month === addMonthsToYearMonth(currentMonth, 1))).toBe(true);

    const until = addMonthsToYearMonth(currentMonth, 24);
    expect(await ensureSubscriptionOccurrences(db, until)).toBe(0);
    expect(await db.transactions.count()).toBe(2);
  });

  it("excluir com scope 'this' não é recriado por ensureSubscriptionOccurrences", async () => {
    const db = newDb();
    const pm = await pix(db);
    await createTransaction(db, {
      type: "subscription",
      description: "Cloud",
      amount: 15,
      date: firstDate,
      payment_method_id: pm.id,
    });

    const rows = await db.transactions.where("type").equals("subscription").toArray();
    rows.sort((a, b) => a.date.localeCompare(b.date));
    const deletedDate = rows[3].date;
    await deleteTransaction(db, rows[3].id, { scope: "this" });
    expect(await db.transactions.count()).toBe(12);

    const until = addMonthsToYearMonth(currentMonth, 14);
    expect(await ensureSubscriptionOccurrences(db, until)).toBe(2);
    const after = await db.transactions.toArray();
    expect(after.some((r) => r.date === deletedDate)).toBe(false);
    expect(after.length).toBe(14);
  });

  it("fatura paga é imutável: compra avulsa e parcelamento no período pago caem na próxima aberta", async () => {
    const db = newDb();
    const pm = await card(db);
    const initial = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "Original",
        amount: 100,
        date: "2026-03-02",
        payment_method_id: pm.id,
      }),
    );
    const marchId = initial.invoice_id!;
    await payInvoice(db, marchId);

    const lateSingle = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "Atrasada",
        amount: 50,
        date: "2026-03-03",
        payment_method_id: pm.id,
      }),
    );
    expect(lateSingle.invoice_id).toBe(await invoiceIdFor(db, pm.id, "2026-04"));
    expect(lateSingle.due_date).toBe("2026-04-12");

    const inst = (await createTransaction(db, {
      type: "installment",
      description: "Parcela",
      amount: 200,
      date: "2026-03-01",
      installments_count: 2,
      payment_method_id: pm.id,
    })) as InstallmentCreation;
    expect(inst.installments[0].invoice_id).toBe(await invoiceIdFor(db, pm.id, "2026-04"));
    expect(inst.installments[1].invoice_id).toBe(await invoiceIdFor(db, pm.id, "2026-04"));

    // Total da fatura paga permanece 100 (apenas a transação original)
    const marchTxs = await db.transactions.where("invoice_id").equals(marchId).toArray();
    expect(marchTxs.length).toBe(1);
    expect(marchTxs[0].amount_cents).toBe(10000);
  });

  it("excluir a única compra de uma fatura aberta remove a fatura vazia", async () => {
    const db = newDb();
    const pm = await card(db);
    const tx = asSingle(
      await createTransaction(db, {
        type: "single",
        description: "Única",
        amount: 40,
        date: "2026-03-04",
        payment_method_id: pm.id,
      }),
    );
    expect(await db.invoices.count()).toBe(1);

    await deleteTransaction(db, tx.id);
    expect(await db.invoices.count()).toBe(0);
  });
});

describe("deleteInstallmentGroup", () => {
  it("devolve { deleted: n }", async () => {
    const db = newDb();
    const pm = await pix(db);
    const result = (await createTransaction(db, {
      type: "installment",
      description: "Cama",
      amount: 30,
      date: "2026-03-10",
      installments_count: 3,
      payment_method_id: pm.id,
    })) as InstallmentCreation;

    expect(await deleteInstallmentGroup(db, result.installment_group_id)).toEqual({ deleted: 3 });
    expect(await db.transactions.count()).toBe(0);
  });
});

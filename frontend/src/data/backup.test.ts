import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { createDb, TABLE_NAMES, type FinanceDB } from "./db";
import { exportBackup, importBackup, type BackupV1 } from "./backup";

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
});

async function seedAll(db: FinanceDB, data: BackupV1["data"]): Promise<void> {
  for (const name of TABLE_NAMES) {
    await db.table(name).bulkAdd(data[name] as never[]);
  }
}

function fixture(): BackupV1 {
  const categoryId = uid();
  const paymentMethodId = uid();
  const invoiceId = uid();
  const goalId = uid();
  const physicalDebtorId = uid();
  const legalDebtorId = uid();
  const incomeCategoryId = uid();

  return {
    format: "financial-dashboard-backup",
    version: 1,
    exported_at: TS,
    data: {
      categories: [
        {
          id: categoryId,
          name: "Mercado",
          color: "#22C55E",
          icon: "shopping-cart",
          is_default: false,
          created_at: TS,
        },
      ],
      payment_methods: [
        {
          id: paymentMethodId,
          name: "Cartão Nubank",
          type: "credit_card",
          color: "#8B5CF6",
          is_default: false,
          closing_day: 5,
          due_day: 12,
          credit_limit_cents: 500000,
          created_at: TS,
        },
      ],
      transactions: [
        {
          id: uid(),
          type: "single",
          description: "Mercado do mês",
          amount_cents: 12990,
          date: "2026-01-10",
          due_date: null,
          category_id: categoryId,
          payment_method_id: paymentMethodId,
          installment_group_id: null,
          installment_number: null,
          installment_total: null,
          is_paid: false,
          invoice_id: invoiceId,
          subscription_group_id: null,
          subscription_end_month: null,
          created_at: TS,
        },
        {
          id: uid(),
          type: "subscription",
          description: "Streaming",
          amount_cents: 5590,
          date: "2026-01-15",
          due_date: null,
          category_id: null,
          payment_method_id: paymentMethodId,
          installment_group_id: null,
          installment_number: null,
          installment_total: null,
          is_paid: true,
          invoice_id: null,
          subscription_group_id: uid(),
          subscription_end_month: null,
          created_at: TS,
        },
      ],
      invoices: [
        {
          id: invoiceId,
          payment_method_id: paymentMethodId,
          ref_month: "2026-01",
          closing_date: "2026-01-05",
          due_date: "2026-01-12",
          is_paid: false,
          paid_at: null,
          created_at: TS,
        },
      ],
      savings_goals: [
        {
          id: goalId,
          name: "Reserva de emergência",
          description: null,
          icon: "piggy-bank",
          color: "#F5D800",
          target_amount_cents: 1000000,
          current_amount_cents: 250000,
          target_date: "2026-12-31",
          status: "active",
          auto_contribution: true,
          auto_amount_cents: 50000,
          auto_frequency: "monthly",
          auto_next_date: "2026-02-01",
          created_at: TS,
          updated_at: TS,
        },
      ],
      savings_transactions: [
        {
          id: uid(),
          goal_id: goalId,
          type: "deposit",
          amount_cents: 250000,
          note: "Aporte inicial",
          date: "2026-01-02",
          is_automatic: false,
          to_usable: false,
          created_at: TS,
        },
      ],
      physical_debtors: [
        {
          id: physicalDebtorId,
          name: "João",
          contact: "11999999999",
          original_amount_cents: 20000,
          current_balance_cents: 15000,
          due_date: "2026-03-01",
          status: "active",
          notes: null,
          created_at: TS,
          updated_at: TS,
        },
      ],
      physical_debt_payments: [
        {
          id: uid(),
          debtor_id: physicalDebtorId,
          amount_cents: 5000,
          payment_date: "2026-01-20",
          note: null,
          created_at: TS,
        },
      ],
      legal_debtors: [
        {
          id: legalDebtorId,
          institution_name: "Banco X",
          debt_type: "loan",
          contracted_amount_cents: 1200000,
          total_installments: 12,
          current_installment: 2,
          installment_amount_cents: 100000,
          outstanding_balance_cents: 1000000,
          due_day: 10,
          next_due_date: "2026-02-10",
          interest_rate: 1.99,
          status: "active",
          notes: null,
          created_at: TS,
          updated_at: TS,
        },
      ],
      legal_debt_payments: [
        {
          id: uid(),
          legal_debtor_id: legalDebtorId,
          installment_number: 1,
          amount_paid_cents: 100000,
          payment_date: "2026-01-10",
          note: null,
          created_at: TS,
        },
      ],
      income_categories: [
        {
          id: incomeCategoryId,
          name: "Salário",
          color: "#3B82F6",
          icon: "briefcase",
          is_default: true,
          created_at: TS,
        },
      ],
      incomes: [
        {
          id: uid(),
          category_id: incomeCategoryId,
          type: "salary",
          description: "Salário janeiro",
          source: "Empresa Y",
          amount_cents: 750000,
          received_date: "2026-01-05",
          is_recurring: true,
          recurrence_frequency: "monthly",
          recurrence_group_id: uid(),
          expected_date: null,
          is_received: true,
          notes: null,
          created_at: TS,
        },
      ],
      financial_peace: [],
    },
  };
}

describe("exportBackup / importBackup", () => {
  it("export → import em outro db → export gera o mesmo data", async () => {
    const source = newDb();
    const target = newDb();

    await seedAll(source, fixture().data);

    const first = await exportBackup(source);
    await importBackup(target, JSON.parse(JSON.stringify(first)));
    const second = await exportBackup(target);

    expect(second.data).toEqual(first.data);
  });

  it("ida e volta export → import (mesmo db) → export é idêntica", async () => {
    const db = newDb();
    await seedAll(db, fixture().data);

    const first = await exportBackup(db);
    await importBackup(db, JSON.parse(JSON.stringify(first)));
    const second = await exportBackup(db);
    await importBackup(db, JSON.parse(JSON.stringify(second)));
    const third = await exportBackup(db);

    expect(second.data).toEqual(first.data);
    expect(third.data).toEqual(first.data);
    expect(Object.keys(third.data).sort()).toEqual(Object.keys(first.data).sort());
  });
});

describe("financial_peace no backup", () => {
  const row = {
    id: "default" as const,
    receita_mensal_cents: 500000,
    gastos_fixos_sem_financiamento_cents: 120000,
    parcela_financiamento_cents: null,
    investimento_mensal_atual_cents: null,
    reserva_emergencia_atual_cents: 3000000,
    patrimonio_investido_atual_cents: null,
    reserva_meta_id: null,
    updated_at: TS,
  };

  it("backup antigo sem a chave financial_peace importa e deixa a tabela vazia", async () => {
    const db = newDb();
    const legacy = fixture();
    delete (legacy.data as unknown as Record<string, unknown>).financial_peace;

    await expect(importBackup(db, legacy)).resolves.toBeUndefined();
    expect(await db.financial_peace.count()).toBe(0);
  });

  it("roundtrip com 1 linha preserva os dados", async () => {
    const db = newDb();
    await db.financial_peace.put(row);

    const exported = await exportBackup(db);
    expect(exported.data.financial_peace).toEqual([row]);

    const target = newDb();
    await importBackup(target, JSON.parse(JSON.stringify(exported)));
    expect(await target.financial_peace.toArray()).toEqual([row]);
  });

  it("reserva_meta_id string|null é aceito e campo ausente em backup antigo importa", async () => {
    const metaId = uid();
    const comMeta = fixture();
    comMeta.data.financial_peace.push({ ...row, reserva_meta_id: metaId });
    const dbA = newDb();
    await expect(importBackup(dbA, comMeta)).resolves.toBeUndefined();
    expect((await dbA.financial_peace.get("default"))?.reserva_meta_id).toBe(metaId);

    const semMeta = fixture();
    semMeta.data.financial_peace.push({ ...row, reserva_meta_id: null });
    const dbB = newDb();
    await expect(importBackup(dbB, semMeta)).resolves.toBeUndefined();
    expect((await dbB.financial_peace.get("default"))?.reserva_meta_id).toBeNull();

    const antigo = fixture();
    const legacyRow = { ...row } as Record<string, unknown>;
    delete legacyRow.reserva_meta_id;
    antigo.data.financial_peace.push(legacyRow as unknown as typeof row);
    const dbC = newDb();
    await expect(importBackup(dbC, antigo)).resolves.toBeUndefined();
    expect(await dbC.financial_peace.count()).toBe(1);
  });

  it("rejeita receita zero e campo negativo", async () => {
    const db = newDb();

    const zero = fixture();
    zero.data.financial_peace.push({ ...row, receita_mensal_cents: 0 });
    await expect(importBackup(db, zero)).rejects.toThrow(/receita_mensal_cents/);

    const negative = fixture();
    negative.data.financial_peace.push({ ...row, reserva_emergencia_atual_cents: -1 });
    await expect(importBackup(db, negative)).rejects.toThrow(/reserva_emergencia_atual_cents/);

    const fracional = fixture();
    fracional.data.financial_peace.push({ ...row, gastos_fixos_sem_financiamento_cents: 10.5 });
    await expect(importBackup(db, fracional)).rejects.toThrow(
      /gastos_fixos_sem_financiamento_cents/,
    );
  });
});

describe("importBackup — validação", () => {
  it("rejeita version 2 e format inválido sem alterar o banco", async () => {
    const db = newDb();
    await db.categories.add(fixture().data.categories[0]);

    const version2 = { ...fixture(), version: 2 } as unknown;
    await expect(importBackup(db, version2)).rejects.toThrow(/versão/i);

    const wrongFormat = { ...fixture(), format: "outro-backup" } as unknown;
    await expect(importBackup(db, wrongFormat)).rejects.toThrow(/formato/i);

    expect(await db.categories.count()).toBe(1);
    expect(await db.transactions.count()).toBe(0);
  });

  it("rejeita entidade inválida (amount_cents fracionário) e mantém os dados anteriores", async () => {
    const db = newDb();
    const previous = fixture().data;
    await seedAll(db, previous);
    const before = await exportBackup(db);

    const invalid = fixture();
    invalid.data.transactions[0].amount_cents = 10.5;

    await expect(importBackup(db, invalid)).rejects.toThrow(/amount_cents/);

    const after = await exportBackup(db);
    expect(after.data).toEqual(before.data);
    expect(await db.transactions.count()).toBe(previous.transactions.length);
  });

  it("rejeita campo obrigatório ausente", async () => {
    const db = newDb();
    const invalid = fixture();
    delete (invalid.data.categories[0] as unknown as Record<string, unknown>).is_default;

    await expect(importBackup(db, invalid)).rejects.toThrow(/is_default/);
    expect(await db.categories.count()).toBe(0);
  });

  it("rejeita campo desconhecido", async () => {
    const db = newDb();
    const invalid = fixture();
    (invalid.data.categories[0] as unknown as Record<string, unknown>).extra = "x";

    await expect(importBackup(db, invalid)).rejects.toThrow(/Unrecognized|unrecognized/i);
    expect(await db.categories.count()).toBe(0);
  });

  it("rejeita cartão de crédito sem closing_day/due_day", async () => {
    const db = newDb();

    const noClosing = fixture();
    noClosing.data.payment_methods[0].closing_day = null;
    await expect(importBackup(db, noClosing)).rejects.toThrow(/closing_day/);

    const noDue = fixture();
    noDue.data.payment_methods[0].due_day = null;
    await expect(importBackup(db, noDue)).rejects.toThrow(/due_day/);

    // fora do cartão de crédito, null é permitido
    const pix = fixture();
    pix.data.payment_methods[0].type = "pix";
    pix.data.payment_methods[0].closing_day = null;
    pix.data.payment_methods[0].due_day = null;
    await expect(importBackup(db, pix)).resolves.toBeUndefined();
  });

  it("valida data de calendário real", async () => {
    const db = newDb();

    const feb30 = fixture();
    feb30.data.transactions[0].date = "2026-02-30";
    await expect(importBackup(db, feb30)).rejects.toThrow(/data/i);

    const month45 = fixture();
    month45.data.transactions[0].date = "2026-13-45";
    await expect(importBackup(db, month45)).rejects.toThrow(/data/i);

    const leap = fixture();
    leap.data.transactions[0].date = "2028-02-29";
    await expect(importBackup(db, leap)).resolves.toBeUndefined();
  });

  it("rejeita amount_cents zero e negativo", async () => {
    const db = newDb();

    const zero = fixture();
    zero.data.transactions[0].amount_cents = 0;
    await expect(importBackup(db, zero)).rejects.toThrow(/amount_cents/);

    const negative = fixture();
    negative.data.transactions[0].amount_cents = -100;
    await expect(importBackup(db, negative)).rejects.toThrow(/amount_cents/);

    const zeroSavings = fixture();
    zeroSavings.data.savings_transactions[0].amount_cents = 0;
    await expect(importBackup(db, zeroSavings)).rejects.toThrow(/amount_cents/);

    const zeroIncome = fixture();
    zeroIncome.data.incomes[0].amount_cents = 0;
    await expect(importBackup(db, zeroIncome)).rejects.toThrow(/amount_cents/);

    // saldos podem ser zero
    const zeroBalance = fixture();
    zeroBalance.data.savings_goals[0].current_amount_cents = 0;
    zeroBalance.data.physical_debtors[0].current_balance_cents = 0;
    zeroBalance.data.legal_debtors[0].outstanding_balance_cents = 0;
    await expect(importBackup(db, zeroBalance)).resolves.toBeUndefined();
  });
});

describe("importBackup — atomicidade", () => {
  it("falha no bulkAdd deixa o banco exatamente como estava", async () => {
    const db = newDb();
    await seedAll(db, fixture().data);
    const before = await exportBackup(db);

    // JSON válido no zod, mas viola o índice único [payment_method_id+ref_month].
    const invalid = fixture();
    invalid.data.invoices.push({ ...invalid.data.invoices[0], id: uid() });
    invalid.data.categories[0].name = "Outro nome";

    await expect(importBackup(db, invalid)).rejects.toThrow();

    const after = await exportBackup(db);
    expect(after.data).toEqual(before.data);
    expect(await db.invoices.count()).toBe(1);
    expect(await db.categories.count()).toBe(1);
    expect((await db.categories.toArray())[0].name).toBe("Mercado");
  });

  it("ids duplicados na mesma tabela também abortam a transação", async () => {
    const db = newDb();
    await seedAll(db, fixture().data);
    const before = await exportBackup(db);

    const invalid = fixture();
    invalid.data.categories.push({ ...invalid.data.categories[0] });

    await expect(importBackup(db, invalid)).rejects.toThrow();
    expect((await exportBackup(db)).data).toEqual(before.data);
  });
});

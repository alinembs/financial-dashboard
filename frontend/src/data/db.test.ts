import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb, requestPersistentStorage, TABLE_NAMES, type FinanceDB, type MetaEntry } from "./db";
import type { Invoice } from "./types";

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
  vi.unstubAllGlobals();
});

function invoice(paymentMethodId: string, refMonth: string): Invoice {
  return {
    id: uid(),
    payment_method_id: paymentMethodId,
    ref_month: refMonth,
    closing_date: "2026-01-05",
    due_date: "2026-01-12",
    is_paid: false,
    paid_at: null,
    created_at: TS,
  };
}

describe("invoices — índice único [payment_method_id+ref_month]", () => {
  it("rejeita dois registros com o mesmo payment_method_id+ref_month", async () => {
    const db = newDb();
    const paymentMethodId = uid();

    await db.invoices.add(invoice(paymentMethodId, "2026-01"));

    await expect(db.invoices.add(invoice(paymentMethodId, "2026-01"))).rejects.toThrow();

    // outro mês ou outro cartão continua permitido
    await expect(db.invoices.add(invoice(paymentMethodId, "2026-02"))).resolves.toBeTruthy();
    await expect(db.invoices.add(invoice(uid(), "2026-01"))).resolves.toBeTruthy();
    expect(await db.invoices.count()).toBe(3);
  });
});

describe("version(2) — tabela meta", () => {
  it("cria o store meta e mantém os stores existentes", async () => {
    const db = newDb();
    await db.open();

    expect(db.tables.map((t) => t.name).sort()).toEqual(
      [...TABLE_NAMES, "meta"].sort(),
    );

    const entry: MetaEntry = { key: "seed.payment_methods", value: "2026-01-01T00:00:00.000Z" };
    await db.meta.put(entry);
    expect(await db.meta.get(entry.key)).toEqual(entry);
  });

  it("meta não aparece em TABLE_NAMES (backup não vê a tabela)", () => {
    expect(TABLE_NAMES as readonly string[]).not.toContain("meta");
  });
});

describe("version(3) — tabela financial_peace", () => {
  it("cria o store financial_peace e TABLE_NAMES o contém", async () => {
    const db = newDb();
    await db.open();

    expect(db.tables.map((t) => t.name)).toContain("financial_peace");
    expect(TABLE_NAMES as readonly string[]).toContain("financial_peace");

    const row = {
      id: "default" as const,
      receita_mensal_cents: 500000,
      gastos_fixos_sem_financiamento_cents: null,
      parcela_financiamento_cents: null,
      investimento_mensal_atual_cents: null,
      reserva_emergencia_atual_cents: null,
      patrimonio_investido_atual_cents: null,
      updated_at: TS,
    };
    await db.financial_peace.put(row);
    expect(await db.financial_peace.get("default")).toEqual(row);
  });

  it("mantém os stores da v2", async () => {
    const db = newDb();
    await db.open();

    expect(db.tables.map((t) => t.name).sort()).toEqual(
      [...TABLE_NAMES, "meta"].sort(),
    );
  });
});

describe("requestPersistentStorage", () => {
  it("retorna false quando navigator.storage não existe", async () => {
    vi.stubGlobal("navigator", {});

    await expect(requestPersistentStorage()).resolves.toBe(false);
  });
});

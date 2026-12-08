import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { createDb, type FinanceDB } from "../db";
import type { Category, Transaction } from "../types";
import { createCategory, deleteCategory, listCategories, updateCategory } from "./categories";

const uid = () => crypto.randomUUID();
const opened: FinanceDB[] = [];

function newDb(): FinanceDB {
  const db = createDb(`financial-dashboard-categories-test-${uid()}`);
  opened.push(db);
  return db;
}

afterEach(async () => {
  while (opened.length > 0) {
    const db = opened.pop()!;
    await db.delete();
  }
});

function category(overrides: Partial<Category> = {}): Category {
  return {
    id: uid(),
    name: "Mercado",
    color: "#AABBCC",
    icon: "cart",
    is_default: false,
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function transaction(categoryId: string | null): Transaction {
  return {
    id: uid(),
    type: "single",
    description: "Compra",
    amount_cents: 1000,
    date: "2026-01-10",
    due_date: null,
    category_id: categoryId,
    payment_method_id: null,
    installment_group_id: null,
    installment_number: null,
    installment_total: null,
    is_paid: false,
    invoice_id: null,
    subscription_group_id: null,
    subscription_end_month: null,
    created_at: "2026-01-10T00:00:00.000Z",
  };
}

describe("listCategories", () => {
  it("lista todas as categorias com padrão primeiro e nome em ordem", async () => {
    const db = newDb();
    const personal = category({ name: "Alimentação" });
    const def = category({ name: "Moradia", is_default: true });
    const alma = category({ name: "Água" });
    await db.categories.bulkAdd([personal, def, alma]);

    const rows = await listCategories(db);

    expect(rows.map((r) => r.name)).toEqual(["Moradia", "Água", "Alimentação"]);
    expect(Object.keys(rows[0]).sort()).toEqual(
      ["id", "name", "color", "icon", "is_default", "created_at"].sort(),
    );
  });
});

describe("createCategory", () => {
  it("cria com is_default false, created_at ISO e nome aparado", async () => {
    const db = newDb();

    const created = await createCategory(db, { name: "  Lazer  ", color: "#112233" });

    expect(created).toMatchObject({
      name: "Lazer",
      color: "#112233",
      icon: null,
      is_default: false,
    });
    expect(created.id).toBeTypeOf("string");
    expect(new Date(created.created_at).toISOString()).toBe(created.created_at);
    expect(await db.categories.count()).toBe(1);
  });

  it("rejeita nome vazio com 400", async () => {
    const db = newDb();
    await expect(createCategory(db, { name: "   " })).rejects.toMatchObject({
      name: "RepoError",
      status: 400,
    });
    expect(await db.categories.count()).toBe(0);
  });

  it("rejeita cor fora do padrão #RRGGBB com 400", async () => {
    const db = newDb();
    await expect(createCategory(db, { name: "Lazer", color: "azul" })).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe("updateCategory", () => {
  it("atualiza apenas os campos enviados", async () => {
    const db = newDb();
    const existing = category({ icon: "cart" });
    await db.categories.add(existing);

    const updated = await updateCategory(db, existing.id, { name: "Feira" });

    expect(updated).toEqual({ ...existing, name: "Feira" });
    expect((await db.categories.get(existing.id))!.name).toBe("Feira");
  });

  it("retorna 404 quando a categoria não existe", async () => {
    const db = newDb();
    await expect(updateCategory(db, uid(), { name: "X" })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("retorna 403 ao tentar editar categoria padrão", async () => {
    const db = newDb();
    const def = category({ is_default: true });
    await db.categories.add(def);

    await expect(updateCategory(db, def.id, { name: "X" })).rejects.toMatchObject({
      status: 403,
      message: "Cannot modify a default category",
    });
    expect((await db.categories.get(def.id))!.name).toBe(def.name);
  });

  it("rejeita corpo vazio com 400", async () => {
    const db = newDb();
    const existing = category();
    await db.categories.add(existing);
    await expect(updateCategory(db, existing.id, {})).rejects.toMatchObject({ status: 400 });
  });
});

describe("deleteCategory", () => {
  it("exclui a categoria", async () => {
    const db = newDb();
    const existing = category();
    await db.categories.add(existing);

    await deleteCategory(db, existing.id);

    expect(await db.categories.get(existing.id)).toBeUndefined();
  });

  it("retorna 404 quando não existe e 403 para categoria padrão", async () => {
    const db = newDb();
    const def = category({ is_default: true });
    await db.categories.add(def);

    await expect(deleteCategory(db, uid())).rejects.toMatchObject({ status: 404 });
    await expect(deleteCategory(db, def.id)).rejects.toMatchObject({ status: 403 });
    expect(await db.categories.get(def.id)).toBeDefined();
  });

  it("categoria em uso: transações ficam sem categoria (ON DELETE SET NULL)", async () => {
    const db = newDb();
    const existing = category();
    const other = category({ name: "Outra" });
    const txInUse = transaction(existing.id);
    const txOther = transaction(other.id);
    await db.categories.bulkAdd([existing, other]);
    await db.transactions.bulkAdd([txInUse, txOther]);

    await deleteCategory(db, existing.id);

    expect((await db.transactions.get(txInUse.id))!.category_id).toBeNull();
    expect((await db.transactions.get(txOther.id))!.category_id).toBe(other.id);
  });
});

/**
 * Repositório local das categorias de transação (porte de
 * api/src/services/category.service.js para o Dexie).
 *
 * Contrato: toda função recebe o banco (`db: FinanceDB`) como 1º argumento e os
 * demais argumentos do service original SEM `userId`; devolve o mesmo formato
 * que o service devolvia para o controller.
 */
import { z } from "zod";
import type { FinanceDB } from "../db";
import type { Category } from "../types";
import { RepoError, badRequest, notFound } from "./errors";

// ── validação (porte de api/src/validators/category.validators.js) ───────────

/** Reutilizável: valida cor hexadecimal #RRGGBB */
const hexColor = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "color must be a valid hex color (#RRGGBB)")
  .nullable()
  .optional();

const icon = z
  .string()
  .trim()
  .max(50, "icon name must be at most 50 characters")
  .nullable()
  .optional();

export const createCategorySchema = z.object({
  name: z
    .string({ required_error: "name is required" })
    .trim()
    .min(1, "name must not be empty")
    .max(100, "name must be at most 100 characters"),
  color: hexColor,
  icon,
});

export const updateCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "name must not be empty")
      .max(100, "name must be at most 100 characters")
      .optional(),
    color: hexColor,
    icon,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

function parse<S extends z.ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw badRequest(
      "Validation error",
      result.error.issues.map((issue) => ({
        field: issue.path.join(".") || "body",
        message: issue.message,
        code: issue.code,
      })),
    );
  }
  return result.data;
}

/** Ordenação por nome com acentos (equivalente ao ORDER BY name do Postgres). */
const byName = (a: string, b: string) => a.localeCompare(b, "pt-BR");

// ── leitura ─────────────────────────────────────────────────────────────────

/**
 * Espelha `WHERE is_default = TRUE OR user_id = $1 ORDER BY is_default DESC, name`.
 * Sem usuários no PWA local, todas as categorias pertencem ao "dono" local.
 */
export async function listCategories(db: FinanceDB): Promise<Category[]> {
  const rows = await db.categories.toArray();
  return rows.sort(
    (a, b) => Number(b.is_default) - Number(a.is_default) || byName(a.name, b.name),
  );
}

// ── escrita ─────────────────────────────────────────────────────────────────

export async function createCategory(db: FinanceDB, data: unknown): Promise<Category> {
  const input = parse(createCategorySchema, data);

  const category: Category = {
    id: crypto.randomUUID(),
    name: input.name,
    color: input.color ?? null,
    icon: input.icon ?? null,
    is_default: false,
    created_at: new Date().toISOString(),
  };

  await db.categories.add(category);
  return category;
}

/**
 * Espelha `getOwnedCategory`: 404 se não existir, 403 se for categoria padrão
 * (ForbiddenError no service). Sem `user_id` local, não existe "Access denied".
 */
async function getEditableCategory(db: FinanceDB, id: string): Promise<Category> {
  const cat = await db.categories.get(id);
  if (!cat) throw notFound("Category");
  if (cat.is_default) throw new RepoError(403, "Cannot modify a default category");
  return cat;
}

export async function updateCategory(
  db: FinanceDB,
  id: string,
  data: unknown,
): Promise<Category> {
  const input = parse(updateCategorySchema, data);
  const current = await getEditableCategory(db, id);

  const patch: Partial<Category> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.color !== undefined) patch.color = input.color;
  if (input.icon !== undefined) patch.icon = input.icon;
  if (Object.keys(patch).length === 0) return current;

  await db.categories.update(id, patch);
  return { ...current, ...patch };
}

/**
 * Exclui a categoria. Como o schema Postgres declara
 * `transactions.category_id REFERENCES categories(id) ON DELETE SET NULL`,
 * as transações que a usavam passam a ficar sem categoria.
 */
export async function deleteCategory(db: FinanceDB, id: string): Promise<void> {
  await getEditableCategory(db, id);

  await db.transaction("rw", db.categories, db.transactions, async () => {
    await db.transactions.where("category_id").equals(id).modify({ category_id: null });
    await db.categories.delete(id);
  });
}

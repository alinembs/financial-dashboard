/**
 * Repositório local das formas de pagamento (porte de
 * api/src/services/paymentMethod.service.js).
 *
 * Contrato: toda função recebe `db` como 1º argumento e os demais argumentos do
 * service sem `userId`. O retorno mantém o formato que a API devolvia (nomes de
 * campo snake_case, dinheiro em reais `number`, ordenação `is_default DESC, name`).
 */

import type { FinanceDB } from "../db";
import type { PaymentMethod, PaymentMethodType } from "../types";
import { assertCycle, type Cycle } from "../../domain/billing";
import { fromCents, toCents } from "../../domain/shared";
import { RepoError, badRequest, conflict, notFound } from "./errors";
import { recalculateOpenInvoices } from "./invoices";

/** Tipos aceitos (mesmo enum dos validators da API). */
export const PAYMENT_METHOD_TYPES: readonly PaymentMethodType[] = [
  "credit_card",
  "debit",
  "pix",
  "cash",
  "other",
];

/** Linha devolvida pela API: dinheiro do limite em reais. */
export interface PaymentMethodRow {
  id: string;
  name: string;
  type: PaymentMethodType;
  color: string | null;
  is_default: boolean;
  closing_day: number | null;
  due_day: number | null;
  /** Limite em reais (a API devolvia `credit_limit` do Postgres). */
  credit_limit: number | null;
  created_at: string;
}

export interface PaymentMethodInput {
  name: string;
  type: PaymentMethodType;
  color?: string | null;
  /** Obrigatório (1..31) quando type === 'credit_card'. */
  closing_day?: number | null;
  /** Obrigatório (1..31) quando type === 'credit_card'. */
  due_day?: number | null;
  /** Limite em reais (number|string). */
  credit_limit?: number | string | null;
}

/** Atualização parcial — mesmos campos da criação. */
export type PaymentMethodPatch = Partial<PaymentMethodInput>;

const uid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

function toRow(pm: PaymentMethod): PaymentMethodRow {
  return {
    id: pm.id,
    name: pm.name,
    type: pm.type,
    color: pm.color,
    is_default: pm.is_default,
    closing_day: pm.closing_day,
    due_day: pm.due_day,
    credit_limit: pm.credit_limit_cents === null ? null : Number(fromCents(pm.credit_limit_cents)),
    created_at: pm.created_at,
  };
}

function assertName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) throw badRequest("name é obrigatório");
  if (name.length > 100) throw badRequest("name deve ter no máximo 100 caracteres");
  return name;
}

function assertType(raw: unknown): PaymentMethodType {
  if (!PAYMENT_METHOD_TYPES.includes(raw as PaymentMethodType)) {
    throw badRequest(`type deve ser um de: ${PAYMENT_METHOD_TYPES.join(", ")}`);
  }
  return raw as PaymentMethodType;
}

/** Exige um ciclo válido (assertCycle) para cartão de crédito. */
function assertCardCycle(closingDay: unknown, dueDay: unknown): Cycle {
  if (closingDay == null || dueDay == null) {
    throw badRequest("closing_day e due_day são obrigatórios quando type = 'credit_card'");
  }
  const cycle: Cycle = { closingDay: Number(closingDay), dueDay: Number(dueDay) };
  try {
    assertCycle(cycle);
  } catch {
    throw badRequest("closing_day e due_day devem ser inteiros em 1..31");
  }
  return cycle;
}

/** Converte o limite de reais para centavos inteiros (>= 0). */
function limitCents(value: number | string | null): number | null {
  if (value === null) return null;
  let cents: number;
  try {
    cents = toCents(value);
  } catch {
    throw badRequest("credit_limit inválido");
  }
  if (cents < 0) throw badRequest("credit_limit não pode ser negativo");
  return cents;
}

/** Espelha `ORDER BY is_default DESC, name`. */
function order(a: PaymentMethod, b: PaymentMethod): number {
  if (a.is_default !== b.is_default) return a.is_default ? -1 : 1;
  return a.name.localeCompare(b.name);
}

export async function listPaymentMethods(db: FinanceDB): Promise<PaymentMethodRow[]> {
  const rows = await db.payment_methods.toArray();
  return rows.sort(order).map(toRow);
}

export async function createPaymentMethod(
  db: FinanceDB,
  data: PaymentMethodInput,
): Promise<PaymentMethodRow> {
  const name = assertName(data?.name);
  const type = assertType(data?.type);
  const cycle = type === "credit_card" ? assertCardCycle(data.closing_day, data.due_day) : null;
  const limit = data.credit_limit == null ? null : limitCents(data.credit_limit);

  const pm: PaymentMethod = {
    id: uid(),
    name,
    type,
    color: data.color ?? null,
    is_default: false,
    closing_day: cycle?.closingDay ?? null,
    due_day: cycle?.dueDay ?? null,
    credit_limit_cents: limit,
    created_at: nowIso(),
  };

  await db.payment_methods.add(pm);
  return toRow(pm);
}

/**
 * Atualização parcial. Quando o ciclo do cartão muda (closing_day/due_day), as
 * faturas abertas são recalculadas na MESMA transação.
 */
export async function updatePaymentMethod(
  db: FinanceDB,
  id: string,
  data: PaymentMethodPatch,
): Promise<PaymentMethodRow> {
  return db.transaction("rw", db.payment_methods, db.invoices, db.transactions, async () => {
    const existing = await db.payment_methods.get(id);
    if (!existing) throw notFound("Payment method");
    if (existing.is_default) {
      throw new RepoError(403, "Cannot modify a default payment method");
    }

    const type = data.type === undefined ? existing.type : assertType(data.type);

    if (existing.type === "credit_card" && type !== "credit_card") {
      const txCount = await db.transactions.where("payment_method_id").equals(id).count();
      if (txCount > 0) {
        throw conflict(
          "Não é possível alterar o tipo de um cartão com transações vinculadas; crie outra forma de pagamento",
        );
      }
    }

    const closing = data.closing_day === undefined ? existing.closing_day : data.closing_day;
    const due = data.due_day === undefined ? existing.due_day : data.due_day;
    const cycle = type === "credit_card" ? assertCardCycle(closing, due) : null;

    const patch: Partial<PaymentMethod> = {
      type,
      closing_day: cycle?.closingDay ?? null,
      due_day: cycle?.dueDay ?? null,
    };
    if (data.name !== undefined) patch.name = assertName(data.name);
    if (data.color !== undefined) patch.color = data.color ?? null;
    if (data.credit_limit !== undefined) {
      patch.credit_limit_cents = data.credit_limit === null ? null : limitCents(data.credit_limit);
    }

    const cycleChanged =
      cycle !== null &&
      (cycle.closingDay !== existing.closing_day || cycle.dueDay !== existing.due_day);

    await db.payment_methods.update(id, patch);
    if (cycleChanged) await recalculateOpenInvoices(db, id);

    const fresh = await db.payment_methods.get(id);
    if (!fresh) throw notFound("Payment method");
    return toRow(fresh);
  });
}

/**
 * Exclui a forma de pagamento. Se houver qualquer transação vinculada, rejeita
 * com 409 (mesmo comportamento da FK NO ACTION do Postgres). Sem transações,
 * remove também faturas vazias remanescentes.
 */
export async function deletePaymentMethod(db: FinanceDB, id: string): Promise<void> {
  await db.transaction("rw", db.payment_methods, db.invoices, db.transactions, async () => {
    const existing = await db.payment_methods.get(id);
    if (!existing) throw notFound("Payment method");
    if (existing.is_default) {
      throw new RepoError(403, "Cannot modify a default payment method");
    }

    const txCount = await db.transactions.where("payment_method_id").equals(id).count();
    if (txCount > 0) {
      throw conflict("Não é possível excluir uma forma de pagamento com transações vinculadas");
    }

    await db.invoices.where("payment_method_id").equals(id).delete();
    await db.payment_methods.delete(id);
  });
}

/**
 * Adaptador local que implementa a mesma interface do cliente Axios (`api.get`,
 * `api.post`, `api.put`, `api.patch`, `api.delete`) sobre o IndexedDB (Dexie),
 * sem nenhuma chamada de rede.
 *
 * Na primeira abertura (banco vazio), cria categorias e formas de pagamento
 * padrão e solicita armazenamento persistente (`navigator.storage.persist()`).
 * Também garante as ocorrências de assinaturas até +12 meses uma vez por sessão.
 */

import { db, requestPersistentStorage, type FinanceDB } from "@/data/db";
import { addMonthsToYearMonth, todayLocal, yearMonthOf } from "@/domain/shared";
import { RepoError } from "@/data/repos/errors";
import * as categoriesRepo from "@/data/repos/categories";
import * as paymentMethodsRepo from "@/data/repos/paymentMethods";
import * as transactionsRepo from "@/data/repos/transactions";
import * as invoicesRepo from "@/data/repos/invoices";
import * as dashboardRepo from "@/data/repos/dashboard";
import * as savingsRepo from "@/data/repos/savings";
import * as debtsRepo from "@/data/repos/debts";
import * as incomesRepo from "@/data/repos/incomes";
import * as financialPeaceRepo from "@/data/repos/financialPeace";

export interface LocalRequestConfig {
  params?: Record<string, unknown>;
  data?: unknown;
  headers?: Record<string, string>;
}

export interface LocalResponse<T = unknown> {
  data: T;
  status: number;
}

export interface LocalApiError extends Error {
  response: {
    status: number;
    data: {
      error: string;
      message: string;
      details?: unknown;
    };
  };
}

function toApiError(err: unknown): LocalApiError {
  const status = err instanceof RepoError ? err.status : 500;
  const message = err instanceof Error ? err.message : "Erro interno local";
  const details = err instanceof RepoError ? err.details : undefined;
  const out = new Error(message) as LocalApiError;
  out.response = {
    status,
    data: { error: message, message, details },
  };
  return out;
}

let bootPromise: Promise<void> | null = null;

/** Marca persistente (tabela `meta`) de que as formas padrão já foram semeadas. */
export const PAYMENT_METHODS_SEED_KEY = "seed.payment_methods";

/**
 * Inicialização idempotente executada antes da primeira operação no banco:
 * 1. Pede persistência ao navegador.
 * 2. Se categorias/categorias de receita estiverem vazias, semeia padrões
 *    básicos. As formas de pagamento padrão têm semeadura única por banco
 *    (marca em `meta`), então excluí-las não as traz de volta.
 * 3. Garante ocorrências de assinaturas até mês atual + 12.
 */
export function ensureLocalReady(targetDb: FinanceDB = db): Promise<void> {
  if (targetDb !== db) return initDb(targetDb);
  if (!bootPromise) {
    bootPromise = initDb(db).catch((err) => {
      bootPromise = null;
      throw err;
    });
  }
  return bootPromise;
}

async function initDb(targetDb: FinanceDB): Promise<void> {
  await requestPersistentStorage();

  const [catCount, pmCount, incCatCount, pmSeeded] = await Promise.all([
    targetDb.categories.count(),
    targetDb.payment_methods.count(),
    targetDb.income_categories.count(),
    targetDb.meta.get(PAYMENT_METHODS_SEED_KEY),
  ]);

  const now = new Date().toISOString();

  if (catCount === 0) {
    await targetDb.categories.bulkAdd([
      { id: crypto.randomUUID(), name: "Alimentação", color: "#F5D800", icon: "🍔", is_default: true, created_at: now },
      { id: crypto.randomUUID(), name: "Transporte", color: "#3B82F6", icon: "🚗", is_default: true, created_at: now },
      { id: crypto.randomUUID(), name: "Moradia", color: "#10B981", icon: "🏠", is_default: true, created_at: now },
      { id: crypto.randomUUID(), name: "Saúde", color: "#EF4444", icon: "💊", is_default: true, created_at: now },
      { id: crypto.randomUUID(), name: "Lazer", color: "#A855F7", icon: "🎬", is_default: true, created_at: now },
      { id: crypto.randomUUID(), name: "Outros", color: "#9CA3AF", icon: "📦", is_default: true, created_at: now },
    ]);
  }

  // Formas de pagamento: semeadura única por banco. A marca em `meta` impede
  // recriar Pix/Débito/Dinheiro depois que o usuário as excluir. Bancos antigos
  // (com métodos e sem marca) não ganham duplicatas — só recebem a marca.
  if (!pmSeeded) {
    if (pmCount === 0) {
      await targetDb.payment_methods.bulkAdd([
        { id: crypto.randomUUID(), name: "Pix", type: "pix", color: "#10B981", is_default: true, closing_day: null, due_day: null, credit_limit_cents: null, created_at: now },
        { id: crypto.randomUUID(), name: "Débito", type: "debit", color: "#3B82F6", is_default: true, closing_day: null, due_day: null, credit_limit_cents: null, created_at: now },
        { id: crypto.randomUUID(), name: "Dinheiro", type: "cash", color: "#F5D800", is_default: true, closing_day: null, due_day: null, credit_limit_cents: null, created_at: now },
      ]);
    }
    await targetDb.meta.put({ key: PAYMENT_METHODS_SEED_KEY, value: now });
  }

  if (incCatCount === 0) {
    await targetDb.income_categories.bulkAdd([
      { id: crypto.randomUUID(), name: "Salário", color: "#10B981", icon: null, is_default: true, created_at: now },
      { id: crypto.randomUUID(), name: "Freelance", color: "#3B82F6", icon: null, is_default: true, created_at: now },
      { id: crypto.randomUUID(), name: "Outros", color: "#9CA3AF", icon: null, is_default: true, created_at: now },
    ]);
  }

  const horizon = addMonthsToYearMonth(yearMonthOf(todayLocal()), 12);
  await transactionsRepo.ensureSubscriptionOccurrences(targetDb, horizon);
}

function parseUrl(rawUrl: string, params?: Record<string, unknown>): {
  path: string;
  query: Record<string, string>;
} {
  const [rawPath, rawSearch] = rawUrl.split("?");
  const path = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const query: Record<string, string> = {};

  if (rawSearch) {
    const sp = new URLSearchParams(rawSearch);
    sp.forEach((value, key) => {
      query[key] = value;
    });
  }
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") {
        query[key] = String(value);
      }
    }
  }
  return { path: path.replace(/\/+$/, "") || "/", query };
}

async function dispatch(
  targetDb: FinanceDB,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  rawUrl: string,
  body?: unknown,
  config?: LocalRequestConfig,
): Promise<LocalResponse<unknown>> {
  await ensureLocalReady(targetDb);
  const { path, query } = parseUrl(rawUrl, config?.params);
  const payload = body !== undefined ? body : config?.data;
  const segments = path.split("/").filter(Boolean);
  const [resource, id, sub] = segments;

  try {
    // ── Auth (modo offline sem login) ─────────────────────────────────────
    if (resource === "auth") {
      if (method === "GET" && id === "me") {
        return {
          status: 200,
          data: { id: "local", name: "Modo Offline", email: "local@dispositivo", created_at: new Date().toISOString() },
        };
      }
      return { status: 200, data: { ok: true } };
    }

    // ── Paz Financeira ────────────────────────────────────────────────────
    if (resource === "financial-peace") {
      if (method === "GET" && !id) {
        return { status: 200, data: await financialPeaceRepo.getFinancialPeace(targetDb) };
      }
      if (method === "PUT" && !id) {
        return {
          status: 200,
          data: await financialPeaceRepo.saveFinancialPeace(targetDb, payload),
        };
      }
    }

    // ── Dashboard ─────────────────────────────────────────────────────────
    if (resource === "dashboard") {
      if (method === "GET" && id === "summary") {
        return { status: 200, data: await dashboardRepo.getSummary(targetDb, query.month) };
      }
      if (method === "GET" && id === "monthly-variation") {
        const months = query.months ? Number(query.months) : 12;
        return {
          status: 200,
          data: await dashboardRepo.getMonthlyVariation(targetDb, months, query.until),
        };
      }
    }

    // ── Categories ────────────────────────────────────────────────────────
    if (resource === "categories") {
      if (method === "GET" && !id) {
        return { status: 200, data: await categoriesRepo.listCategories(targetDb) };
      }
      if (method === "POST" && !id) {
        return { status: 201, data: await categoriesRepo.createCategory(targetDb, payload as never) };
      }
      if (method === "PUT" && id) {
        return { status: 200, data: await categoriesRepo.updateCategory(targetDb, id, payload as never) };
      }
      if (method === "DELETE" && id) {
        await categoriesRepo.deleteCategory(targetDb, id);
        return { status: 204, data: null };
      }
    }

    // ── Payment Methods ───────────────────────────────────────────────────
    if (resource === "payment-methods") {
      if (method === "GET" && !id) {
        return { status: 200, data: await paymentMethodsRepo.listPaymentMethods(targetDb) };
      }
      if (method === "POST" && !id) {
        return { status: 201, data: await paymentMethodsRepo.createPaymentMethod(targetDb, payload as never) };
      }
      if (method === "PUT" && id) {
        return { status: 200, data: await paymentMethodsRepo.updatePaymentMethod(targetDb, id, payload as never) };
      }
      if (method === "DELETE" && id) {
        await paymentMethodsRepo.deletePaymentMethod(targetDb, id);
        return { status: 204, data: null };
      }
    }

    // ── Invoices ──────────────────────────────────────────────────────────
    if (resource === "invoices") {
      if (method === "GET" && !id) {
        const isPaid =
          query.is_paid === "true" ? true : query.is_paid === "false" ? false : undefined;
        const rows = await invoicesRepo.listInvoices(targetDb, {
          paymentMethodId: query.payment_method_id,
          month: query.month ?? query.ref_month,
        });
        return {
          status: 200,
          data: isPaid === undefined ? rows : rows.filter((r) => r.is_paid === isPaid),
        };
      }
      if (method === "GET" && id && !sub) {
        return { status: 200, data: await invoicesRepo.getInvoice(targetDb, id) };
      }
      if (method === "POST" && id && sub === "pay") {
        return { status: 200, data: await invoicesRepo.payInvoice(targetDb, id) };
      }
      if (method === "POST" && id && sub === "reopen") {
        return { status: 200, data: await invoicesRepo.unpayInvoice(targetDb, id) };
      }
    }

    // ── Transactions ──────────────────────────────────────────────────────
    if (resource === "transactions") {
      if (method === "GET" && !id) {
        return {
          status: 200,
          data: await transactionsRepo.listTransactions(targetDb, {
            month: query.month,
            type: query.type as never,
            category_id: query.category_id,
            payment_method_id: query.payment_method_id,
          }),
        };
      }
      if (method === "POST" && !id) {
        return { status: 201, data: await transactionsRepo.createTransaction(targetDb, payload as never) };
      }
      if (method === "PUT" && id && !sub) {
        return { status: 200, data: await transactionsRepo.updateTransaction(targetDb, id, payload as never) };
      }
      if (method === "DELETE" && id === "group" && sub) {
        return { status: 200, data: await transactionsRepo.deleteInstallmentGroup(targetDb, sub) };
      }
      if (method === "DELETE" && id && !sub) {
        const scope = query.scope === "future" ? "future" : "one";
        await transactionsRepo.deleteTransaction(targetDb, id, { scope });
        return { status: 204, data: null };
      }
    }

    // ── Savings ───────────────────────────────────────────────────────────
    if (resource === "savings") {
      if (method === "GET" && !id) {
        const status = query.status && query.status !== "all" ? (query.status as never) : undefined;
        return { status: 200, data: await savingsRepo.listGoals(targetDb, { status }) };
      }
      if (method === "POST" && !id) {
        return { status: 201, data: await savingsRepo.createGoal(targetDb, payload) };
      }
      if (method === "GET" && id && !sub) {
        return { status: 200, data: await savingsRepo.getGoal(targetDb, id) };
      }
      if (method === "PUT" && id && !sub) {
        return { status: 200, data: await savingsRepo.updateGoal(targetDb, id, payload) };
      }
      if (method === "DELETE" && id && !sub) {
        const confirm = Boolean((payload as { confirm_withdrawal?: boolean } | undefined)?.confirm_withdrawal);
        return { status: 200, data: await savingsRepo.deleteGoal(targetDb, id, confirm) };
      }
      if (method === "POST" && id && sub === "deposit") {
        return { status: 201, data: await savingsRepo.deposit(targetDb, id, payload) };
      }
      if (method === "POST" && id && sub === "withdraw") {
        return { status: 201, data: await savingsRepo.withdraw(targetDb, id, payload) };
      }
      if (method === "GET" && id && sub === "transactions") {
        const page = query.page ? Number(query.page) : 1;
        const limit = query.limit ? Number(query.limit) : 20;
        const type = query.type as "deposit" | "withdrawal" | undefined;
        const res = await savingsRepo.listTransactions(targetDb, id, page, limit, type);
        return {
          status: 200,
          data: { data: res.rows, meta: { total: res.total, page, limit } },
        };
      }
    }

    // ── Physical Debts ────────────────────────────────────────────────────
    if (resource === "physical-debts") {
      if (method === "GET" && id === "alerts" && sub === "upcoming") {
        return { status: 200, data: await debtsRepo.upcomingAlerts(targetDb) };
      }
      if (method === "GET" && !id) {
        const status = query.status && query.status !== "all" ? (query.status as never) : undefined;
        return { status: 200, data: await debtsRepo.listDebts(targetDb, { status }) };
      }
      if (method === "POST" && !id) {
        return { status: 201, data: await debtsRepo.createDebt(targetDb, payload) };
      }
      if (method === "GET" && id && !sub) {
        return { status: 200, data: await debtsRepo.getDebt(targetDb, id) };
      }
      if (method === "PUT" && id && !sub) {
        return { status: 200, data: await debtsRepo.updateDebt(targetDb, id, payload) };
      }
      if (method === "DELETE" && id && !sub) {
        const confirm = query.confirm === "true";
        await debtsRepo.deleteDebt(targetDb, id, confirm);
        return { status: 204, data: null };
      }
      if (method === "POST" && id && sub === "pay") {
        return { status: 201, data: await debtsRepo.addPayment(targetDb, id, payload) };
      }
      if (method === "GET" && id && sub === "payments") {
        const page = query.page ? Number(query.page) : 1;
        const limit = query.limit ? Number(query.limit) : 20;
        const res = await debtsRepo.listPayments(targetDb, id, page, limit);
        return { status: 200, data: { data: res.rows, meta: { total: res.total, page, limit } } };
      }
    }

    // ── Legal Debts ───────────────────────────────────────────────────────
    if (resource === "legal-debts") {
      if (method === "GET" && id === "alerts" && sub === "upcoming") {
        return { status: 200, data: await debtsRepo.alertsUpcomingLegalDebts(targetDb) };
      }
      if (method === "GET" && id === "summary") {
        return { status: 200, data: await debtsRepo.summaryLegalDebts(targetDb) };
      }
      if (method === "GET" && !id) {
        const status = query.status && query.status !== "all" ? (query.status as never) : undefined;
        return {
          status: 200,
          data: await debtsRepo.listLegalDebts(targetDb, { status, type: query.type as never }),
        };
      }
      if (method === "POST" && !id) {
        return { status: 201, data: await debtsRepo.createLegalDebt(targetDb, payload) };
      }
      if (method === "GET" && id && !sub) {
        return { status: 200, data: await debtsRepo.getLegalDebt(targetDb, id) };
      }
      if (method === "PUT" && id && !sub) {
        return { status: 200, data: await debtsRepo.updateLegalDebt(targetDb, id, payload) };
      }
      if (method === "DELETE" && id && !sub) {
        return { status: 200, data: await debtsRepo.deleteLegalDebt(targetDb, id) };
      }
      if (method === "POST" && id && sub === "pay") {
        return { status: 201, data: await debtsRepo.payLegalDebt(targetDb, id, payload) };
      }
      if (method === "GET" && id && sub === "payments") {
        const page = query.page ? Number(query.page) : 1;
        const limit = query.limit ? Number(query.limit) : 20;
        const res = await debtsRepo.listLegalDebtPayments(targetDb, id, page, limit);
        return { status: 200, data: { data: res.rows, meta: { total: res.total, page, limit } } };
      }
    }

    // ── Incomes ───────────────────────────────────────────────────────────
    if (resource === "incomes") {
      if (method === "GET" && id === "summary") {
        return { status: 200, data: await incomesRepo.summaryIncomes(targetDb, query.month) };
      }
      if (method === "GET" && id === "forecast") {
        const limit = query.limit ? Number(query.limit) : 10;
        return { status: 200, data: await incomesRepo.forecastIncomes(targetDb, limit) };
      }
      if (id === "categories") {
        if (method === "GET" && !sub) {
          return { status: 200, data: await incomesRepo.listCategories(targetDb) };
        }
        if (method === "POST" && !sub) {
          return { status: 201, data: await incomesRepo.createCategory(targetDb, payload) };
        }
        if (method === "DELETE" && sub) {
          await incomesRepo.deleteCategory(targetDb, sub);
          return { status: 204, data: null };
        }
      }
      if (method === "GET" && !id) {
        return {
          status: 200,
          data: await incomesRepo.listIncomes(targetDb, {
            month: query.month,
            type: query.type as never,
            isReceived: query.is_received as never,
          }),
        };
      }
      if (method === "POST" && !id) {
        return { status: 201, data: await incomesRepo.createIncome(targetDb, payload) };
      }
      if (method === "PUT" && id && !sub) {
        return { status: 200, data: await incomesRepo.updateIncome(targetDb, id, payload) };
      }
      if (method === "PATCH" && id && sub === "mark-received") {
        return { status: 200, data: await incomesRepo.markReceived(targetDb, id, payload) };
      }
      if (method === "DELETE" && id && !sub) {
        const scope = (query.apply_to as "this" | "this_and_future" | "all" | undefined) ?? "this";
        await incomesRepo.deleteIncome(targetDb, id, scope);
        return { status: 204, data: null };
      }
    }

    throw new RepoError(404, `Rota local não encontrada: ${method} ${path}`);
  } catch (err) {
    throw toApiError(err);
  }
}

export function createLocalApi(targetDb: FinanceDB = db) {
  return {
    get: <T = unknown>(url: string, config?: LocalRequestConfig) =>
      dispatch(targetDb, "GET", url, undefined, config) as Promise<LocalResponse<T>>,
    post: <T = unknown>(url: string, data?: unknown, config?: LocalRequestConfig) =>
      dispatch(targetDb, "POST", url, data, config) as Promise<LocalResponse<T>>,
    put: <T = unknown>(url: string, data?: unknown, config?: LocalRequestConfig) =>
      dispatch(targetDb, "PUT", url, data, config) as Promise<LocalResponse<T>>,
    patch: <T = unknown>(url: string, data?: unknown, config?: LocalRequestConfig) =>
      dispatch(targetDb, "PATCH", url, data, config) as Promise<LocalResponse<T>>,
    delete: <T = unknown>(url: string, config?: LocalRequestConfig) =>
      dispatch(targetDb, "DELETE", url, undefined, config) as Promise<LocalResponse<T>>,
  };
}

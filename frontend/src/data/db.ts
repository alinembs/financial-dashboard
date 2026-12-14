import Dexie, { type Table } from "dexie";
import type {
  Category,
  FinancialPeaceSettings,
  Income,
  IncomeCategory,
  Invoice,
  LegalDebtor,
  LegalDebtPayment,
  PaymentMethod,
  PhysicalDebtor,
  PhysicalDebtPayment,
  SavingsGoal,
  SavingsTransaction,
  Transaction,
} from "./types";

export const DB_NAME = "financial-dashboard";

/** Ordem/nomes das tabelas — também as chaves de `data` no backup JSON. */
export const TABLE_NAMES = [
  "categories",
  "payment_methods",
  "transactions",
  "invoices",
  "savings_goals",
  "savings_transactions",
  "physical_debtors",
  "physical_debt_payments",
  "legal_debtors",
  "legal_debt_payments",
  "income_categories",
  "incomes",
  "financial_peace",
] as const;

/**
 * Par chave/valor de controle interno (ex.: marcas de semeadura única).
 * NÃO faz parte de `TABLE_NAMES`: o backup não enxerga `meta`; "apagar todos os
 * dados" (settings.tsx) limpa `meta` à parte para o seed voltar a rodar.
 */
export interface MetaEntry {
  key: string;
  value: string;
}

export class FinanceDB extends Dexie {
  meta!: Table<MetaEntry, string>;
  categories!: Table<Category, string>;
  payment_methods!: Table<PaymentMethod, string>;
  transactions!: Table<Transaction, string>;
  invoices!: Table<Invoice, string>;
  savings_goals!: Table<SavingsGoal, string>;
  savings_transactions!: Table<SavingsTransaction, string>;
  physical_debtors!: Table<PhysicalDebtor, string>;
  physical_debt_payments!: Table<PhysicalDebtPayment, string>;
  legal_debtors!: Table<LegalDebtor, string>;
  legal_debt_payments!: Table<LegalDebtPayment, string>;
  income_categories!: Table<IncomeCategory, string>;
  incomes!: Table<Income, string>;
  financial_peace!: Table<FinancialPeaceSettings, string>;

  constructor(name: string = DB_NAME) {
    super(name);

    this.version(1).stores({
      // Nota: IndexedDB não indexa booleanos (is_paid, is_default, is_received,
      // is_automatic, is_recurring, to_usable...). Filtros booleanos devem usar
      // `.filter(...)` sobre a coleção, nunca um índice.
      categories: "id, name",
      payment_methods: "id, name, type",
      transactions:
        "id, date, type, category_id, payment_method_id, invoice_id, installment_group_id, " +
        "subscription_group_id, [payment_method_id+date]",
      invoices: "id, payment_method_id, ref_month, &[payment_method_id+ref_month]",
      savings_goals: "id, status, target_date, created_at",
      savings_transactions: "id, goal_id, type, date, created_at, [goal_id+date]",
      physical_debtors: "id, status, due_date, created_at",
      physical_debt_payments: "id, debtor_id, payment_date, created_at",
      legal_debtors: "id, status, next_due_date, created_at",
      legal_debt_payments: "id, legal_debtor_id, payment_date, created_at",
      income_categories: "id, name",
      incomes:
        "id, category_id, type, received_date, expected_date, recurrence_group_id, created_at",
    });

    // v2: tabela de marcas internas (sem upgrade() — só criação do store).
    this.version(2).stores({
      categories: "id, name",
      payment_methods: "id, name, type",
      transactions:
        "id, date, type, category_id, payment_method_id, invoice_id, installment_group_id, " +
        "subscription_group_id, [payment_method_id+date]",
      invoices: "id, payment_method_id, ref_month, &[payment_method_id+ref_month]",
      savings_goals: "id, status, target_date, created_at",
      savings_transactions: "id, goal_id, type, date, created_at, [goal_id+date]",
      physical_debtors: "id, status, due_date, created_at",
      physical_debt_payments: "id, debtor_id, payment_date, created_at",
      legal_debtors: "id, status, next_due_date, created_at",
      legal_debt_payments: "id, legal_debtor_id, payment_date, created_at",
      income_categories: "id, name",
      incomes:
        "id, category_id, type, received_date, expected_date, recurrence_group_id, created_at",
      meta: "key",
    });

    // v3: preferências da Paz Financeira (linha única, id "default").
    this.version(3).stores({
      categories: "id, name",
      payment_methods: "id, name, type",
      transactions:
        "id, date, type, category_id, payment_method_id, invoice_id, installment_group_id, " +
        "subscription_group_id, [payment_method_id+date]",
      invoices: "id, payment_method_id, ref_month, &[payment_method_id+ref_month]",
      savings_goals: "id, status, target_date, created_at",
      savings_transactions: "id, goal_id, type, date, created_at, [goal_id+date]",
      physical_debtors: "id, status, due_date, created_at",
      physical_debt_payments: "id, debtor_id, payment_date, created_at",
      legal_debtors: "id, status, next_due_date, created_at",
      legal_debt_payments: "id, legal_debtor_id, payment_date, created_at",
      income_categories: "id, name",
      incomes:
        "id, category_id, type, received_date, expected_date, recurrence_group_id, created_at",
      meta: "key",
      financial_peace: "id",
    });
  }
}

/** Instância única usada pelo app. */
export const db = new FinanceDB();

/** Instância isolada — usada por testes (um nome de banco por teste). */
export function createDb(name: string): FinanceDB {
  return new FinanceDB(name);
}

/**
 * Pede armazenamento persistente ao navegador (evita despejo do IndexedDB).
 * Retorna `false` quando a API não existe; nunca lança.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (storage && typeof storage.persist === "function") {
      return await storage.persist();
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Tipos das entidades do banco local (Dexie/IndexedDB) do PWA offline.
 *
 * Espelham as tabelas Postgres (db/init.sql, 02_expand.sql, 03_hardening.sql,
 * 04_carryover.sql) SEM `users`/`refresh_tokens` e SEM a coluna `user_id`,
 * mantendo os nomes de coluna em snake_case para facilitar o porte das queries.
 *
 * Convenções:
 * - IDs: string (UUID via crypto.randomUUID())
 * - Datas: "YYYY-MM-DD" (string)
 * - Timestamps (created_at/paid_at/updated_at): ISO string
 * - Dinheiro: inteiro em centavos, todo campo monetário termina em `_cents`
 */

export type PaymentMethodType = "credit_card" | "debit" | "pix" | "cash" | "other";

export type TransactionType = "single" | "subscription" | "installment";

export type SavingsGoalStatus = "active" | "completed" | "cancelled";
export type AutoFrequency = "daily" | "weekly" | "monthly";
export type SavingsTransactionType = "deposit" | "withdrawal";

export type PhysicalDebtStatus = "active" | "paid" | "renegotiated";

export type LegalDebtType = "loan" | "financing" | "credit_card" | "overdraft" | "other";
export type LegalDebtStatus = "active" | "paid" | "renegotiated" | "defaulted";

export type IncomeType = "salary" | "freelance" | "rental" | "investment" | "bonus" | "other";
export type RecurrenceFrequency = "weekly" | "monthly" | "yearly";

// ── categories ───────────────────────────────────────────────────────────────

export interface Category {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  is_default: boolean;
  created_at: string;
}

// ── payment_methods ──────────────────────────────────────────────────────────

export interface PaymentMethod {
  id: string;
  name: string;
  type: PaymentMethodType;
  color: string | null;
  is_default: boolean;
  /** Dia de fechamento da fatura (1..31). Obrigatório quando type === 'credit_card'. */
  closing_day: number | null;
  /** Dia de vencimento da fatura (1..31). Obrigatório quando type === 'credit_card'. */
  due_day: number | null;
  credit_limit_cents: number | null;
  created_at: string;
}

// ── invoices ─────────────────────────────────────────────────────────────────

/**
 * Fatura de cartão de crédito. O total NÃO é armazenado — é derivado das
 * transações com `invoice_id` apontando para esta fatura.
 */
export interface Invoice {
  id: string;
  payment_method_id: string;
  /** "YYYY-MM" */
  ref_month: string;
  /** "YYYY-MM-DD" — sempre presente na criação da fatura. */
  closing_date: string;
  /** "YYYY-MM-DD" — sempre presente na criação da fatura. */
  due_date: string;
  is_paid: boolean;
  paid_at: string | null;
  created_at: string;
}

// ── transactions ─────────────────────────────────────────────────────────────

export interface Transaction {
  id: string;
  type: TransactionType;
  description: string;
  amount_cents: number;
  /** "YYYY-MM-DD" */
  date: string;
  due_date: string | null;
  category_id: string | null;
  payment_method_id: string | null;
  /** UUID compartilhado entre parcelas do mesmo parcelamento. */
  installment_group_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  is_paid: boolean;
  /** Fatura do cartão em que a transação foi lançada (apenas crédito). */
  invoice_id: string | null;
  /** Agrupa ocorrências mensais de uma assinatura (geradas em tarefa futura). */
  subscription_group_id: string | null;
  /** "YYYY-MM" — último mês com ocorrência da assinatura; null = sem fim. */
  subscription_end_month: string | null;
  created_at: string;
}

// ── savings_goals / savings_transactions ─────────────────────────────────────

export interface SavingsGoal {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  target_amount_cents: number;
  current_amount_cents: number;
  target_date: string | null;
  status: SavingsGoalStatus;
  auto_contribution: boolean;
  auto_amount_cents: number | null;
  auto_frequency: AutoFrequency | null;
  auto_next_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface SavingsTransaction {
  id: string;
  goal_id: string;
  type: SavingsTransactionType;
  amount_cents: number;
  note: string | null;
  date: string;
  is_automatic: boolean;
  /** TRUE = resgate confirmado como receita usável do mês (04_carryover.sql). */
  to_usable: boolean;
  created_at: string;
}

// ── physical_debtors / physical_debt_payments ────────────────────────────────

export interface PhysicalDebtor {
  id: string;
  name: string;
  contact: string | null;
  original_amount_cents: number;
  current_balance_cents: number;
  due_date: string | null;
  status: PhysicalDebtStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PhysicalDebtPayment {
  id: string;
  debtor_id: string;
  amount_cents: number;
  payment_date: string;
  note: string | null;
  created_at: string;
}

// ── legal_debtors / legal_debt_payments ──────────────────────────────────────

export interface LegalDebtor {
  id: string;
  institution_name: string;
  debt_type: LegalDebtType;
  contracted_amount_cents: number;
  total_installments: number;
  current_installment: number;
  installment_amount_cents: number;
  outstanding_balance_cents: number;
  due_day: number | null;
  next_due_date: string | null;
  interest_rate: number | null;
  status: LegalDebtStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface LegalDebtPayment {
  id: string;
  legal_debtor_id: string;
  installment_number: number;
  amount_paid_cents: number;
  payment_date: string;
  note: string | null;
  created_at: string;
}

// ── income_categories / incomes ──────────────────────────────────────────────

export interface IncomeCategory {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  is_default: boolean;
  created_at: string;
}

export interface Income {
  id: string;
  category_id: string | null;
  type: IncomeType;
  description: string;
  source: string | null;
  amount_cents: number;
  received_date: string;
  is_recurring: boolean;
  recurrence_frequency: RecurrenceFrequency | null;
  recurrence_group_id: string | null;
  expected_date: string | null;
  is_received: boolean;
  notes: string | null;
  created_at: string;
}

// ── financial_peace ──────────────────────────────────────────────────────────

/**
 * Linha única (`id: "default"`) da Paz Financeira. Cada campo monetário é
 * `number | null`: `null` = sem valor salvo (usa a sugestão ou vazio).
 */
export interface FinancialPeaceSettings {
  id: "default";
  receita_mensal_cents: number | null;
  gastos_fixos_sem_financiamento_cents: number | null;
  parcela_financiamento_cents: number | null;
  investimento_mensal_atual_cents: number | null;
  reserva_emergencia_atual_cents: number | null;
  patrimonio_investido_atual_cents: number | null;
  /**
   * Meta de poupança marcada como reserva de emergência. Opcional no tipo
   * apenas para aceitar linhas antigas gravadas sem o campo (lidas como null).
   */
  reserva_meta_id?: string | null;
  updated_at: string;
}

/** Mapa nome-da-tabela → tipo da entidade. */
export interface FinanceDBTables {
  categories: Category;
  payment_methods: PaymentMethod;
  transactions: Transaction;
  invoices: Invoice;
  savings_goals: SavingsGoal;
  savings_transactions: SavingsTransaction;
  physical_debtors: PhysicalDebtor;
  physical_debt_payments: PhysicalDebtPayment;
  legal_debtors: LegalDebtor;
  legal_debt_payments: LegalDebtPayment;
  income_categories: IncomeCategory;
  incomes: Income;
  financial_peace: FinancialPeaceSettings;
}

export type TableName = keyof FinanceDBTables;

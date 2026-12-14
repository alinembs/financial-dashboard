export type { FinancialPeaceSettings } from "../data/types";
export type {
  FinancialPeaceView,
  FinancialPeaceSugestoes,
  FinancialPeaceMetaDisponivel,
} from "../data/repos/financialPeace";
export type {
  FinancialPeaceInput,
  FinancialPeaceRecomendacoes,
  FinancialPeaceAporte,
  FinancialPeaceDiagnostico,
  FinancialPeaceDiagnosticoGastosFixos,
  FinancialPeaceDiagnosticoFinanciamento,
  FinancialPeaceDiagnosticoInvestimentoMensal,
  FinancialPeaceDiagnosticoReserva,
  FinancialPeaceDiagnosticoPatrimonio,
  FinancialPeaceResultado,
  FinancialPeaceField,
  FinancialPeaceOrigem,
  FinancialPeaceEfetivoCampo,
  FinancialPeaceEfetivo,
} from "../domain/financialPeace";

export interface User {
  id: string;
  email: string;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  icon?: string;
}

/** Alinhado ao backend: api/src/validators/paymentMethod.validators.js (PAYMENT_METHOD_TYPES). */
export type PaymentMethodType = "credit_card" | "debit" | "pix" | "cash" | "other";

export interface PaymentMethod {
  id: string;
  name: string;
  type: PaymentMethodType;
  color?: string | null;
  icon?: string | null;
  is_default?: boolean;
  closing_day?: number | null;
  due_day?: number | null;
  credit_limit?: number | null;
}

/** Subtotal de um tipo de lançamento dentro da fatura. */
export interface InvoiceBreakdownItem {
  total: number;
  count: number;
}

export interface InvoiceBreakdown {
  single: InvoiceBreakdownItem;
  installment: InvoiceBreakdownItem;
  subscription: InvoiceBreakdownItem;
}

export interface InvoiceSummary {
  id: string;
  payment_method_id: string;
  payment_method_name?: string | null;
  payment_method_color?: string | null;
  ref_month: string;
  closing_date: string;
  due_date: string;
  is_paid: boolean;
  paid_at: string | null;
  total: number;
  items_count: number;
  breakdown?: InvoiceBreakdown;
}

export interface InvoiceDetail extends InvoiceSummary {
  transactions: Array<
    Transaction & {
      category_name?: string | null;
      category_color?: string | null;
    }
  >;
}

export type TransactionType = "single" | "subscription" | "installment";

/** Alinhado ao backend: transactions (init.sql) + transaction.validators.js. */
export interface Transaction {
  id: string;
  user_id?: string;
  description: string;
  amount: number;
  date: string;
  /** Vencimento (usado em "pagar depois"); null = à vista na data. */
  due_date?: string | null;
  is_paid: boolean;
  type: TransactionType;
  category_id: string | null;
  payment_method_id: string | null;
  installment_number?: number | null;
  /** Total de parcelas do grupo (coluna real: installment_total). */
  installment_total?: number | null;
  installment_group_id?: string | null;
  /** @deprecated alias legado de installment_total (usado em lists.tsx). */
  installments?: number;
  category?: Category;
  payment_method?: PaymentMethod;
  created_at?: string;
}

export interface InstallmentGroup {
  id: string;
  description: string;
  total_installments: number;
  current_installment: number;
  installment_amount: number;
  next_due_date: string | null;
  payment_method?: PaymentMethod;
  category?: Category;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  user: User;
}

/** Resposta de POST /auth/refresh (sem user). */
export interface RefreshResponse {
  access_token: string;
  refresh_token: string;
}

/** Resposta de POST /auth/register — sem tokens, exige login em seguida. */
export interface RegisterResponse {
  message: string;
  user: User;
}

// ── Savings / Porquinhos ──────────────────────────────────────────────────────

export type SavingsGoalStatus = "active" | "completed" | "cancelled";
export type AutoFrequency = "weekly" | "biweekly" | "monthly";

export interface SavingsGoal {
  id: string;
  user_id: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  target_amount: number;
  current_amount: number;
  target_date?: string;
  status: SavingsGoalStatus;
  auto_contribution: boolean;
  auto_amount?: number;
  auto_frequency?: AutoFrequency;
  created_at: string;
  // from view savings_summary
  progress_pct?: number;
  projected_months_to_goal?: number;
}

export type SavingsTransactionType = "deposit" | "withdrawal";

export interface SavingsTransaction {
  id: string;
  goal_id: string;
  type: SavingsTransactionType;
  amount: number;
  note?: string;
  date: string;
  is_automatic: boolean;
  /** Flag informativa do resgate (POST /savings/:id/withdraw to_usable). Não entra no cálculo do summary. */
  to_usable?: boolean;
  created_at: string;
}

// ── Physical Debts / Devedores Físicos ────────────────────────────────────────

export type PhysicalDebtStatus = "active" | "paid" | "renegotiated";

export interface PhysicalDebtor {
  id: string;
  user_id: string;
  name: string;
  contact?: string;
  original_amount: number;
  current_balance: number;
  due_date?: string;
  notes?: string;
  status: PhysicalDebtStatus;
  created_at: string;
}

export interface PhysicalPayment {
  id: string;
  debtor_id: string;
  amount: number;
  payment_date: string;
  note?: string;
  balance_after: number;
  created_at: string;
}

// ── Legal Debts / Devedores Jurídicos ─────────────────────────────────────────

export type LegalDebtStatus = "active" | "paid" | "renegotiated" | "defaulted" | "cancelled";
/** Alinhado ao backend: debts.legal.validators.js (DEBT_TYPES). */
export type LegalDebtType = "loan" | "financing" | "credit_card" | "overdraft" | "other";

export interface LegalDebt {
  id: string;
  user_id: string;
  institution_name: string;
  debt_type: LegalDebtType;
  contracted_amount: number;
  outstanding_balance: number;
  total_installments: number;
  current_installment: number;
  installment_amount: number;
  due_day: number;
  next_due_date: string;
  interest_rate?: number;
  notes?: string;
  status: LegalDebtStatus;
  created_at: string;
  // from view legal_debt_evolution
  paid_pct?: number;
  total_paid?: number;
}

export interface LegalPayment {
  id: string;
  debt_id: string;
  installment_number: number;
  amount_paid: number;
  payment_date: string;
  note?: string;
  created_at: string;
}

export interface LegalDebtSummary {
  total_legal_debt: number;
  by_type: { debt_type: LegalDebtType; total: number; count: number }[];
  next_payments: (LegalDebt & { days_until_due: number })[];
}

// ── Income / Receitas ─────────────────────────────────────────────────────────

/**
 * Alinhado ao backend: income.validators.js (INCOME_TYPES).
 * NOTA: o backend NÃO tem "bonus" (400 se enviado) e TEM "pension".
 */
export type IncomeType =
  | "salary"
  | "freelance"
  | "investment"
  | "rental"
  | "pension"
  | "gift"
  | "other";
/** Alinhado ao backend: income.validators.js (FREQUENCIES). */
export type RecurrenceFrequency = "weekly" | "monthly" | "quarterly" | "yearly";

export interface IncomeCategory {
  id: string;
  user_id?: string;
  name: string;
  color?: string;
  icon?: string;
  is_default?: boolean;
}

export interface Income {
  id: string;
  user_id: string;
  category_id?: string;
  type: IncomeType;
  description: string;
  source?: string;
  amount: number;
  received_date?: string;
  is_recurring: boolean;
  recurrence_frequency?: RecurrenceFrequency;
  recurrence_group_id?: string;
  is_received: boolean;
  expected_date?: string;
  notes?: string;
  created_at: string;
  category?: IncomeCategory;
}

export interface IncomeSummary {
  total_received: number;
  total_expected: number;
  by_type: { type: IncomeType; total: number; percentage: number }[];
  by_category: { category: string; total: number; percentage: number }[];
  monthly_trend: { month: string; total: number }[];
  yoy_growth: number;
}

// ── Dashboard Overview ────────────────────────────────────────────────────────

export interface CashFlowMonth {
  month: string;
  expected_income: number;
  expected_expenses: number;
  debt_payments_due: number;
  net_projection: number;
}

export interface DashboardAlerts {
  physical_debts_due_soon: number;
  legal_debts_due_soon: number;
  goals_near_completion: number;
  overdue_physical_debts: number;
}

export interface DashboardByCategory {
  id: string | null;
  category: string | null;
  color: string | null;
  icon?: string | null;
  total: number;
  percentage: number;
}

export interface DashboardByPaymentMethod {
  id: string | null;
  payment_method: string | null;
  type: PaymentMethodType | null;
  color: string | null;
  total: number;
}

/** Parcelamento ativo agregado (1 linha por installment_group_id). */
export interface ActiveInstallment {
  installment_group_id: string;
  description: string;
  total_amount: number;
  total_parcelas: number;
  remaining: number;
  next_due: string | null;
  remaining_amount: number;
}

export interface MonthlyTrendPoint {
  month: string;
  total: number;
}

export interface DashboardOverview {
  month: string;
  // Gastos
  /** Total gasto no mês (fonte preferida p/ "Gasto total do mês"). */
  total_spent: number;
  by_category: DashboardByCategory[];
  by_payment_method: DashboardByPaymentMethod[];
  subscriptions_total: number;
  subscriptions_list: Transaction[];
  active_installments: ActiveInstallment[];
  monthly_trend: MonthlyTrendPoint[];
  // Overview financeiro
  available_balance: number;
  total_saved_in_goals: number;
  monthly_income: number;
  /** @deprecated o backend não retorna este campo; usar total_spent. */
  monthly_expenses?: number;
  total_physical_debt: number;
  total_legal_debt: number;
  net_worth: number;
  // Saldo remanescente (carryover)
  receita_total: number;
  sobra_anterior: number;
  disponivel: number;
  disponivel_fixo: number;
  disponivel_total: number;
  comprometido: number;
  dividas_pagas_mes: number;
  dividas_fisicas_mes: number;
  dividas_juridicas_mes: number;
  parcelamentos_mes: number;
  aportes_mes: number;
  cash_flow_projection: CashFlowMonth[];
  alerts: DashboardAlerts;
}

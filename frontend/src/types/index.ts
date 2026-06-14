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

export type PaymentMethodType = "credit_card" | "debit_card" | "cash" | "pix" | "other";

export interface PaymentMethod {
  id: string;
  name: string;
  type: PaymentMethodType;
  color?: string;
  icon?: string;
}

export type TransactionType = "single" | "subscription" | "installment";

export interface Transaction {
  id: string;
  description: string;
  amount: number;
  date: string;
  type: TransactionType;
  category_id: string;
  payment_method_id: string;
  installments?: number;
  installment_number?: number;
  installment_group_id?: string;
  category?: Category;
  payment_method?: PaymentMethod;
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
export type LegalDebtType =
  | "loan"
  | "financing"
  | "credit_card"
  | "student_loan"
  | "personal_credit"
  | "other";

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

export type IncomeType =
  | "salary"
  | "freelance"
  | "investment"
  | "rental"
  | "bonus"
  | "gift"
  | "other";
export type RecurrenceFrequency = "weekly" | "biweekly" | "monthly" | "yearly";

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

export interface DashboardOverview {
  available_balance: number;
  total_saved_in_goals: number;
  monthly_income: number;
  monthly_expenses: number;
  total_physical_debt: number;
  total_legal_debt: number;
  net_worth: number;
  cash_flow_projection: CashFlowMonth[];
  alerts: DashboardAlerts;
}

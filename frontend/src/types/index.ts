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

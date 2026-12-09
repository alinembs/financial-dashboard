/**
 * Tipos dos lembretes de vencimento (puros): entradas tolerantes a registros
 * parciais do IndexedDB e a saída consumida pela página e pelo service worker.
 */

export type ReminderKind = "invoice" | "physical" | "legal";

/** Rota para onde a notificação leva ao ser clicada. */
export type ReminderUrl = "/invoices" | "/debts";

export interface Reminder {
  /** `kind:id:due_date` — também usado como `tag` da Notification. */
  key: string;
  kind: ReminderKind;
  title: string;
  body: string;
  url: ReminderUrl;
  /** Vencimento anterior a `today`. */
  overdue: boolean;
}

export interface ReminderInvoiceInput {
  id: string;
  payment_method_id?: string | null;
  /** "YYYY-MM-DD" */
  due_date: string;
  is_paid: boolean;
}

export interface ReminderPhysicalInput {
  id: string;
  name: string;
  /** "YYYY-MM-DD" */
  due_date: string | null;
  status: string;
}

export interface ReminderLegalInput {
  id: string;
  institution_name: string;
  /** "YYYY-MM-DD" */
  next_due_date: string | null;
  status: string;
  current_installment?: number;
  total_installments?: number;
}

export interface RemindersInput {
  invoices?: readonly ReminderInvoiceInput[];
  /** Total da fatura em centavos, por id de fatura (opcional). */
  invoiceTotalsCents?: Record<string, number> | null;
  /** Nome do cartão/meio de pagamento, por id (opcional). */
  cardNames?: Record<string, string> | null;
  physicalDebtors?: readonly ReminderPhysicalInput[];
  legalDebtors?: readonly ReminderLegalInput[];
}

/** Histórico de envio: chave do lembrete -> data ISO do último aviso. */
export type SentLog = Record<string, string>;

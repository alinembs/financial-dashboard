/**
 * Regras puras dos lembretes de vencimento (sem DOM, sem IndexedDB, sem
 * dependências externas) — reaproveitadas pela página e pelo service worker.
 */

import { addDays, type IsoDate } from "../shared";
import type { Reminder, ReminderLegalInput, RemindersInput, SentLog } from "./types";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDate(value: unknown): value is IsoDate {
  return typeof value === "string" && ISO_DATE_RE.test(value);
}

function toUtcMs(iso: IsoDate): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Diferença em dias de calendário (`to - from`), sem depender de fuso. */
function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / 86_400_000);
}

/** "2026-03-10" -> "10/03/2026". */
function formatBr(iso: IsoDate): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Centavos -> "R$ 1.234,56" (sem Intl, para manter o resultado determinístico). */
function formatCents(cents: number): string {
  if (!Number.isFinite(cents)) return "";
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const reais = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}R$ ${reais},${String(abs % 100).padStart(2, "0")}`;
}

function relativeLabel(due: IsoDate, today: IsoDate): string {
  const diff = daysBetween(today, due);
  if (diff === 0) return "vence hoje";
  if (diff === 1) return "vence amanhã";
  if (diff > 1) return `vence em ${diff} dias`;
  if (diff === -1) return "venceu ontem";
  return `venceu há ${-diff} dias`;
}

function joinBody(parts: Array<string | null | undefined>): string {
  return parts.filter((p): p is string => typeof p === "string" && p.length > 0).join(" · ");
}

/**
 * Lembretes que vencem entre `today` e `today + daysAhead` (inclusive), mais os
 * já vencidos que continuam pendentes. Ordenado por vencimento e chave.
 */
export function selectDueReminders(
  input: RemindersInput,
  today: IsoDate,
  daysAhead = 3,
): Reminder[] {
  if (!isIsoDate(today)) throw new Error(`Data inválida (esperado YYYY-MM-DD): ${String(today)}`);
  const span = Number.isFinite(daysAhead) ? Math.max(0, Math.trunc(daysAhead)) : 0;
  const horizon = addDays(today, span);

  const isDue = (date: string | null | undefined): date is IsoDate => {
    if (!isIsoDate(date)) return false;
    return date <= horizon;
  };

  const rows: Array<{ due: IsoDate; reminder: Reminder }> = [];

  const push = (due: IsoDate, reminder: Reminder) => {
    rows.push({ due, reminder });
  };

  for (const invoice of input.invoices ?? []) {
    if (invoice.is_paid || !isDue(invoice.due_date)) continue;
    const cardName = input.cardNames?.[invoice.payment_method_id ?? ""] ?? null;
    const totalCents = input.invoiceTotalsCents?.[invoice.id];
    push(invoice.due_date, {
      key: `invoice:${invoice.id}:${invoice.due_date}`,
      kind: "invoice",
      title: invoice.due_date < today ? "Fatura vencida" : "Fatura a vencer",
      body: joinBody([
        cardName ? `Cartão ${cardName}` : "Fatura do cartão",
        relativeLabel(invoice.due_date, today),
        typeof totalCents === "number" ? formatCents(totalCents) : null,
      ]),
      url: "/invoices",
      overdue: invoice.due_date < today,
    });
  }

  for (const debtor of input.physicalDebtors ?? []) {
    if (debtor.status !== "active" || !isDue(debtor.due_date)) continue;
    const due = debtor.due_date;
    push(due, {
      key: `physical:${debtor.id}:${due}`,
      kind: "physical",
      title: due < today ? "Cobrança vencida" : "Cobrança a vencer",
      body: joinBody([debtor.name, `vencimento ${formatBr(due)}`, relativeLabel(due, today)]),
      url: "/debts",
      overdue: due < today,
    });
  }

  for (const debtor of input.legalDebtors ?? []) {
    if (debtor.status !== "active" && debtor.status !== "defaulted") continue;
    if (!isDue(debtor.next_due_date)) continue;
    const due = debtor.next_due_date;
    push(due, {
      key: `legal:${debtor.id}:${due}`,
      kind: "legal",
      title: due < today ? "Parcela atrasada" : "Parcela a vencer",
      body: joinBody([
        debtor.institution_name,
        installmentLabel(debtor),
        `vencimento ${formatBr(due)}`,
        relativeLabel(due, today),
      ]),
      url: "/debts",
      overdue: due < today,
    });
  }

  rows.sort((a, b) => (a.due === b.due ? a.reminder.key.localeCompare(b.reminder.key) : a.due < b.due ? -1 : 1));
  return rows.map((row) => row.reminder);
}

function installmentLabel(debtor: ReminderLegalInput): string | null {
  if (!debtor.current_installment || !debtor.total_installments) return null;
  return `parcela ${debtor.current_installment}/${debtor.total_installments}`;
}

/**
 * No máximo um aviso por chave por dia. `sentLog` guarda a data do último
 * envio de cada chave; ausência de registro (ou registro de outro dia) libera.
 */
export function shouldNotify(
  key: string,
  sentLog: SentLog | null | undefined,
  today: IsoDate,
): boolean {
  if (!key) return false;
  return sentLog?.[key] !== today;
}

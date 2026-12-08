/**
 * Cálculo de faturas de cartão a partir do dia de fechamento e de vencimento.
 */

import {
  addMonthsToYearMonth,
  clampDay,
  compareIsoDate,
  parseIsoDate,
  yearMonthOf,
  type IsoDate,
  type YearMonth,
} from "../shared";
import { assertCycle, type Cycle, type InvoiceInfo } from "./types";

/** Separa um YYYY-MM validado em ano/mês numéricos. */
function splitYearMonth(ym: YearMonth): { y: number; m: number } {
  addMonthsToYearMonth(ym, 0); // valida o formato
  const [y, m] = ym.split("-").map(Number);
  return { y, m };
}

/**
 * Fatura que fecha no mês `closingMonth`.
 *
 * - closingDate = clampDay(closingMonth, closingDay)
 * - dueDate = clampDay(mês seguinte ao fechamento, dueDay) quando dueDay <= closingDay,
 *   senão clampDay(mesmo mês do fechamento, dueDay)
 * - refMonth = yearMonthOf(dueDate)
 */
export function invoiceForClosingMonth(closingMonth: YearMonth, c: Cycle): InvoiceInfo {
  assertCycle(c);
  const { y, m } = splitYearMonth(closingMonth);
  const closingDate = clampDay(y, m, c.closingDay);

  const dueMonth =
    c.dueDay <= c.closingDay ? addMonthsToYearMonth(closingMonth, 1) : closingMonth;
  const due = splitYearMonth(dueMonth);
  const dueDate = clampDay(due.y, due.m, c.dueDay);

  return { refMonth: yearMonthOf(dueDate), closingDate, dueDate };
}

/**
 * Inversa de `invoiceForClosingMonth`: devolve a fatura cujo vencimento cai em
 * `refMonth` (mês de fechamento = refMonth - 1 quando dueDay <= closingDay,
 * senão o próprio refMonth).
 */
export function invoiceForRefMonth(refMonth: YearMonth, c: Cycle): InvoiceInfo {
  assertCycle(c);
  const closingMonth =
    c.dueDay <= c.closingDay ? addMonthsToYearMonth(refMonth, -1) : refMonth;
  return invoiceForClosingMonth(closingMonth, c);
}

/**
 * Fatura em que a compra `purchaseDate` cai.
 *
 * Sejam F = clampDay(ano/mês da compra, closingDay):
 * - purchaseDate >= F (compra no dia do fechamento ou depois) vai para a fatura
 *   que fecha no mês SEGUINTE;
 * - senão, para a fatura que fecha no mês da compra.
 */
export function invoiceFor(purchaseDate: IsoDate, c: Cycle): InvoiceInfo {
  assertCycle(c);
  const { y, m } = parseIsoDate(purchaseDate);
  const closingInPurchaseMonth = clampDay(y, m, c.closingDay);
  const closingMonth =
    compareIsoDate(purchaseDate, closingInPurchaseMonth) >= 0
      ? addMonthsToYearMonth(yearMonthOf(purchaseDate), 1)
      : yearMonthOf(purchaseDate);
  return invoiceForClosingMonth(closingMonth, c);
}

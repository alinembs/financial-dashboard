/**
 * Mês de caixa em que uma transação é considerada.
 */

import { yearMonthOf, type IsoDate, type YearMonth } from "../shared";
import { invoiceFor } from "./invoice";

/** Forma de pagamento relevante para o caixa (campos do cartão). */
export interface PaymentMethodCycle {
  type: string;
  closing_day: number | null;
  due_day: number | null;
}

/**
 * Mês de caixa da transação.
 *
 * Cartão de crédito com ciclo definido (closing_day e due_day): usa
 * yearMonthOf(due_date) quando houver, senão a fatura da compra.
 * Demais casos (débito, pix, dinheiro, sem método, cartão sem ciclo): mês da data.
 */
export function cashMonth(
  tx: { date: IsoDate; due_date: IsoDate | null },
  paymentMethod: PaymentMethodCycle | null,
): YearMonth {
  if (
    paymentMethod !== null &&
    paymentMethod.type === "credit_card" &&
    paymentMethod.closing_day !== null &&
    paymentMethod.due_day !== null
  ) {
    if (tx.due_date) return yearMonthOf(tx.due_date);
    return invoiceFor(tx.date, {
      closingDay: paymentMethod.closing_day,
      dueDay: paymentMethod.due_day,
    }).refMonth;
  }

  return yearMonthOf(tx.date);
}

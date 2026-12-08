/**
 * Tipos do domínio de faturamento (puros): ciclo do cartão, fatura e ocorrências.
 */

import type { Cents, IsoDate, YearMonth } from "../shared";

/** Ciclo do cartão de crédito: dia de fechamento e dia de vencimento (1..31). */
export interface Cycle {
  closingDay: number;
  dueDay: number;
}

/**
 * Fatura de cartão.
 *
 * REGRA DE REFERÊNCIA: refMonth é o mês (YYYY-MM) da data de VENCIMENTO.
 */
export interface InvoiceInfo {
  refMonth: YearMonth;
  closingDate: IsoDate;
  dueDate: IsoDate;
}

/** Ocorrência mensal de uma compra parcelada ou assinatura. */
export interface Occurrence {
  /** Posição 1..count. */
  index: number;
  /** Data da compra/ocorrência (sem encadear: sempre addMonthsClamp a partir da 1ª). */
  date: IsoDate;
  /** Vencimento da fatura quando há ciclo; null sem ciclo. */
  dueDate: IsoDate | null;
  /** Mês da fatura (mês do vencimento) quando há ciclo; null sem ciclo. */
  refMonth: YearMonth | null;
}

/** Parcela de um parcelamento. */
export interface Parcel extends Occurrence {
  amountCents: Cents;
  number: number;
  total: number;
}

function assertDay(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 1 || value > 31) {
    throw new Error(`${label} deve ser inteiro em 1..31: ${String(value)}`);
  }
}

/** Valida o ciclo: ambos os dias devem ser inteiros em 1..31. */
export function assertCycle(c: Cycle): void {
  assertDay(c.closingDay, "closingDay");
  assertDay(c.dueDay, "dueDay");
}

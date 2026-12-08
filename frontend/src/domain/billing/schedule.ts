/**
 * Cronogramas mensais (assinaturas e parcelamentos) e sua alocação em faturas.
 */

import {
  addDays,
  addMonthsClamp,
  addMonthsToYearMonth,
  splitInstallments,
  type Cents,
  type IsoDate,
  type YearMonth,
} from "../shared";
import { invoiceFor, invoiceForRefMonth } from "./invoice";
import type { Cycle, Occurrence, Parcel } from "./types";

/**
 * Gera `count` ocorrências mensais a partir de `firstDate`.
 *
 * date_i = addMonthsClamp(firstDate, i - 1) — sempre a partir da data original,
 * nunca encadeado. Com ciclo, a 1ª ocorrência usa invoiceFor(firstDate) e a
 * ocorrência i usa invoiceForRefMonth(refMonth1 + (i-1) meses), o que evita
 * pular fatura quando o clamp encurta a data. Sem ciclo, dueDate/refMonth = null.
 */
export function scheduleMonthly(
  firstDate: IsoDate,
  count: number,
  cycle: Cycle | null,
): Occurrence[] {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`Quantidade de ocorrências inválida: ${String(count)}`);
  }

  const firstRefMonth = cycle ? invoiceFor(firstDate, cycle).refMonth : null;
  const result: Occurrence[] = [];

  for (let i = 1; i <= count; i++) {
    const date = addMonthsClamp(firstDate, i - 1);
    let dueDate: IsoDate | null = null;
    let refMonth: YearMonth | null = null;
    if (cycle && firstRefMonth) {
      const info = invoiceForRefMonth(addMonthsToYearMonth(firstRefMonth, i - 1), cycle);
      dueDate = info.dueDate;
      refMonth = info.refMonth;
    }
    result.push({ index: i, date, dueDate, refMonth });
  }

  return result;
}

/**
 * Plano de parcelamento: `n` parcelas de `totalCents`, com valores de
 * splitInstallments (a última absorve a diferença).
 *
 * Com ciclo, dueDate/refMonth vêm de scheduleMonthly. Sem ciclo, dueDate =
 * addDays(date, 5) (regra atual do sistema) e refMonth = null.
 */
export function installmentPlan(
  totalCents: Cents,
  n: number,
  firstDate: IsoDate,
  cycle: Cycle | null,
): Parcel[] {
  const occurrences = scheduleMonthly(firstDate, n, cycle);
  const amounts = splitInstallments(totalCents, n);

  return occurrences.map((occurrence, i) => ({
    ...occurrence,
    amountCents: amounts[i],
    number: occurrence.index,
    total: n,
    dueDate: cycle ? occurrence.dueDate : addDays(occurrence.date, 5),
    refMonth: cycle ? occurrence.refMonth : null,
  }));
}

/**
 * Utilitários de data "puros" (sem browser/React/Dexie).
 *
 * Todas as operações usam componentes locais (getFullYear/getMonth/getDate) e
 * aritmética de calendário — nunca Date.toISOString() nem conversão UTC, pois
 * o Brasil é UTC-3 e a conversão UTC erra o dia/mês durante a noite.
 */

/** Data no formato YYYY-MM-DD. */
export type IsoDate = string;

/** Mês no formato YYYY-MM. */
export type YearMonth = string;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const YEAR_MONTH_RE = /^(\d{4})-(\d{2})$/;

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function pad(value: number, size: number): string {
  return String(value).padStart(size, "0");
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Data de hoje (componentes locais) no formato YYYY-MM-DD. */
export function todayLocal(now: Date = new Date()): IsoDate {
  return formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Monta uma data ISO a partir de ano/mês (1-12)/dia, validando o calendário. */
export function formatIsoDate(y: number, m: number, d: number): IsoDate {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    throw new Error(`Data inválida: ${y}-${m}-${d}`);
  }
  if (m < 1 || m > 12) throw new Error(`Mês inválido: ${m}`);
  if (d < 1 || d > daysInMonth(y, m)) {
    throw new Error(`Dia inválido: ${d} para ${y}-${pad(m, 2)}`);
  }
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

/** Converte YYYY-MM-DD em partes numéricas, validando formato e calendário. */
export function parseIsoDate(value: IsoDate): { y: number; m: number; d: number } {
  const match = ISO_DATE_RE.exec(value ?? "");
  if (!match) {
    throw new Error(`Data ISO inválida (esperado YYYY-MM-DD): ${String(value)}`);
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12) throw new Error(`Mês inválido: ${value}`);
  if (d < 1 || d > daysInMonth(y, m)) throw new Error(`Dia inválido: ${value}`);
  return { y, m, d };
}

/** Quantidade de dias do mês informado (m em 1-12). */
export function daysInMonth(y: number, m: number): number {
  if (!Number.isInteger(y) || m < 1 || m > 12) throw new Error(`Mês inválido: ${m}`);
  if (m === 2 && isLeapYear(y)) return 29;
  return MONTH_DAYS[m - 1];
}

/** Fixa o dia no limite do mês: clampDay(2026, 2, 31) === '2026-02-28'. */
export function clampDay(y: number, m: number, day: number): IsoDate {
  if (!Number.isInteger(day) || day < 1) throw new Error(`Dia inválido: ${day}`);
  return formatIsoDate(y, m, Math.min(day, daysInMonth(y, m)));
}

/**
 * Soma n meses preservando o dia original quando possível; caso contrário usa
 * o último dia do mês de destino (igual a `date + interval 'n month'` no
 * Postgres). n pode ser negativo.
 */
export function addMonthsClamp(d: IsoDate, n: number): IsoDate {
  const { y, m, d: day } = parseIsoDate(d);
  if (!Number.isInteger(n)) throw new Error(`Quantidade de meses inválida: ${n}`);
  const totalMonths = y * 12 + (m - 1) + n;
  const newY = Math.floor(totalMonths / 12);
  const newM = totalMonths - newY * 12 + 1;
  return clampDay(newY, newM, day);
}

/** Soma dias atravessando mês/ano, usando o calendário local (sem UTC). */
export function addDays(d: IsoDate, n: number): IsoDate {
  const { y, m, d: day } = parseIsoDate(d);
  if (!Number.isInteger(n)) throw new Error(`Quantidade de dias inválida: ${n}`);
  // Meio-dia local evita deslocamentos em fusos com mudança de horário.
  const dt = new Date(y, m - 1, day + n, 12, 0, 0, 0);
  return formatIsoDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
}

/** Mês (YYYY-MM) de uma data ISO. */
export function yearMonthOf(d: IsoDate): YearMonth {
  const { y, m } = parseIsoDate(d);
  return `${pad(y, 4)}-${pad(m, 2)}`;
}

/** Soma n meses a um YYYY-MM (n pode ser negativo). */
export function addMonthsToYearMonth(ym: YearMonth, n: number): YearMonth {
  const match = YEAR_MONTH_RE.exec(ym ?? "");
  if (!match) {
    throw new Error(`Mês inválido (esperado YYYY-MM): ${String(ym)}`);
  }
  const m = Number(match[2]);
  if (m < 1 || m > 12) throw new Error(`Mês inválido: ${ym}`);
  if (!Number.isInteger(n)) throw new Error(`Quantidade de meses inválida: ${n}`);
  const totalMonths = Number(match[1]) * 12 + (m - 1) + n;
  const newY = Math.floor(totalMonths / 12);
  const newM = totalMonths - newY * 12 + 1;
  return `${pad(newY, 4)}-${pad(newM, 2)}`;
}

/** Compara duas datas ISO: -1 se a < b, 0 se iguais, 1 se a > b. */
export function compareIsoDate(a: IsoDate, b: IsoDate): -1 | 0 | 1 {
  parseIsoDate(a);
  parseIsoDate(b);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

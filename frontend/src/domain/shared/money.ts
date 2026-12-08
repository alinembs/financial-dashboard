/**
 * Utilitários monetários "puros": dinheiro sempre em centavos inteiros.
 * Nunca somar valores em ponto flutuante.
 */

/** Valor em centavos, sempre inteiro. */
export type Cents = number;

function assertInteger(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${label} deve ser inteiro em centavos: ${String(value)}`);
  }
}

/** Converte números em notação decimal simples (expande notação científica). */
function toPlainString(value: number): string {
  const raw = String(value);
  if (!/[eE]/.test(raw)) return raw;
  if (!Number.isFinite(value) || Math.abs(value) >= 1e21) {
    throw new Error(`Valor monetário fora do intervalo suportado: ${String(value)}`);
  }
  const fixed = value.toFixed(20);
  return fixed.includes(".") ? fixed.replace(/0+$/, "").replace(/\.$/, "") : fixed;
}

/**
 * Converte string ou número em centavos inteiros, arredondando meio para longe
 * do zero a partir da representação decimal exata (sem erro de float):
 * toCents('0.285') === 29 e toCents(1.005) === 101.
 */
export function toCents(v: string | number): Cents {
  let raw: string;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`Valor monetário inválido: ${String(v)}`);
    raw = toPlainString(v);
  } else if (typeof v === "string") {
    raw = v.trim();
  } else {
    throw new Error(`Valor monetário inválido: ${String(v)}`);
  }

  const match = /^([+-])?(\d*)(?:\.(\d*))?$/.exec(raw);
  if (!match || (match[2] === "" && (match[3] ?? "") === "")) {
    throw new Error(`Valor monetário inválido: ${String(v)}`);
  }

  const negative = match[1] === "-";
  const intDigits = match[2] === "" ? "0" : match[2];
  const fracDigits = match[3] ?? "";
  const hundredths = Number(`${fracDigits}00`.slice(0, 2));
  const dropped = fracDigits.slice(2);

  let cents = Number(intDigits) * 100 + hundredths;
  if (dropped.length > 0 && Number(dropped[0]) >= 5) cents += 1;

  return negative ? -cents : cents;
}

/** Formata centavos como string decimal com 2 casas: fromCents(123450) === '1234.50'. */
export function fromCents(c: Cents): string {
  assertInteger(c, "Valor em centavos");
  const sign = c < 0 ? "-" : "";
  const abs = Math.abs(c);
  const reais = Math.floor(abs / 100);
  const cents = abs % 100;
  return `${sign}${reais}.${String(cents).padStart(2, "0")}`;
}

/** Soma valores já convertidos em centavos, sem aritmética flutuante. */
export function sumCents(arr: readonly Cents[]): Cents {
  let total = 0;
  for (const value of arr) {
    assertInteger(value, "Valor em centavos");
    total += value;
  }
  return total;
}

/**
 * Divide um total em n parcelas: cada uma é floor(total/n) (TRUNC) e a última
 * absorve a diferença, garantindo soma exata igual ao total.
 */
export function splitInstallments(totalCents: Cents, n: number): Cents[] {
  assertInteger(totalCents, "Total em centavos");
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`Quantidade de parcelas inválida: ${String(n)}`);
  }
  if (totalCents <= 0) {
    throw new Error(`Total deve ser positivo: ${String(totalCents)}`);
  }

  const base = Math.floor(totalCents / n);
  const parts = new Array<Cents>(n).fill(base);
  parts[n - 1] = totalCents - base * (n - 1);
  return parts;
}

import { describe, expect, it } from "vitest";
import { fromCents, splitInstallments, sumCents, toCents } from "./money";

describe("toCents", () => {
  it("converte strings e números", () => {
    expect(toCents("1234.5")).toBe(123450);
    expect(toCents("1234.56")).toBe(123456);
    expect(toCents(1234.56)).toBe(123456);
    expect(toCents("-10.00")).toBe(-1000);
    expect(toCents("0")).toBe(0);
    expect(toCents(0.1 + 0.2)).toBe(30);
  });

  it("arredonda meio para longe do zero sem erro de float", () => {
    expect(toCents("0.285")).toBe(29);
    expect(toCents(1.005)).toBe(101);
    expect(toCents("0.284")).toBe(28);
    expect(toCents("0.999")).toBe(100);
    expect(toCents("-0.285")).toBe(-29);
  });

  it("lança erro em entrada inválida", () => {
    expect(() => toCents("abc")).toThrow();
    expect(() => toCents("")).toThrow();
    expect(() => toCents("1.2.3")).toThrow();
    expect(() => toCents(Number.NaN)).toThrow();
    expect(() => toCents(Number.POSITIVE_INFINITY)).toThrow();
  });
});

describe("fromCents", () => {
  it("formata com 2 casas", () => {
    expect(fromCents(123450)).toBe("1234.50");
    expect(fromCents(123456)).toBe("1234.56");
    expect(fromCents(0)).toBe("0.00");
    expect(fromCents(-1005)).toBe("-10.05");
    expect(fromCents(5)).toBe("0.05");
  });

  it("faz ida e volta com toCents", () => {
    for (const value of ["1234.50", "0.05", "-10.00", "0.00", "999999.99"]) {
      expect(fromCents(toCents(value))).toBe(value);
    }
    expect(toCents(fromCents(1015))).toBe(1015);
  });

  it("lança erro para centavos não inteiros", () => {
    expect(() => fromCents(10.5)).toThrow();
  });
});

describe("sumCents", () => {
  it("soma sem aritmética flutuante", () => {
    expect(sumCents([10, 20, 30])).toBe(60);
    expect(sumCents([])).toBe(0);
    expect(sumCents([-100, 250])).toBe(150);
    expect(() => sumCents([10.5])).toThrow();
  });
});

describe("splitInstallments", () => {
  it("divide exato quando possível", () => {
    expect(splitInstallments(360000, 12)).toEqual(new Array(12).fill(30000));
  });

  it("coloca a diferença na última parcela", () => {
    expect(splitInstallments(10000, 3)).toEqual([3333, 3333, 3334]);
    expect(splitInstallments(100, 3)).toEqual([33, 33, 34]);
  });

  it("soma exata igual ao total", () => {
    for (const [total, n] of [
      [10000, 3],
      [100, 3],
      [1, 3],
      [123457, 7],
    ]) {
      expect(sumCents(splitInstallments(total, n))).toBe(total);
    }
  });

  it("lança erro para entradas inválidas", () => {
    expect(() => splitInstallments(1000, 0)).toThrow();
    expect(() => splitInstallments(1000, -1)).toThrow();
    expect(() => splitInstallments(0, 3)).toThrow();
    expect(() => splitInstallments(-100, 3)).toThrow();
  });
});

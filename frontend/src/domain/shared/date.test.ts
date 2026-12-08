import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonthsClamp,
  addMonthsToYearMonth,
  clampDay,
  compareIsoDate,
  daysInMonth,
  formatIsoDate,
  parseIsoDate,
  todayLocal,
  yearMonthOf,
} from "./date";

describe("parseIsoDate / formatIsoDate", () => {
  it("converte ida e volta", () => {
    expect(parseIsoDate("2026-01-31")).toEqual({ y: 2026, m: 1, d: 31 });
    expect(formatIsoDate(2026, 1, 31)).toBe("2026-01-31");
  });

  it("lança erro em formato inválido", () => {
    expect(() => parseIsoDate("31/01/2026")).toThrow();
    expect(() => parseIsoDate("2026-1-31")).toThrow();
    expect(() => parseIsoDate("")).toThrow();
    expect(() => parseIsoDate("2026-02-30")).toThrow();
    expect(() => parseIsoDate("2026-13-01")).toThrow();
  });

  it("lança erro em data inexistente ao formatar", () => {
    expect(() => formatIsoDate(2026, 2, 30)).toThrow();
  });
});

describe("daysInMonth", () => {
  it("respeita anos bissextos", () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 1)).toBe(31);
    expect(daysInMonth(2026, 4)).toBe(30);
  });
});

describe("clampDay", () => {
  it("limita ao último dia do mês", () => {
    expect(clampDay(2026, 2, 31)).toBe("2026-02-28");
    expect(clampDay(2028, 2, 31)).toBe("2028-02-29");
    expect(clampDay(2026, 1, 15)).toBe("2026-01-15");
  });
});

describe("addMonthsClamp", () => {
  it("clampa para o último dia do mês", () => {
    expect(addMonthsClamp("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClamp("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonthsClamp("2026-03-31", -1)).toBe("2026-02-28");
  });

  it("preserva o dia quando possível e atravessa anos", () => {
    expect(addMonthsClamp("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonthsClamp("2026-01-15", 13)).toBe("2027-02-15");
    expect(addMonthsClamp("2026-01-15", -13)).toBe("2024-12-15");
    expect(addMonthsClamp("2026-05-10", 0)).toBe("2026-05-10");
  });
});

describe("addDays", () => {
  it("atravessa mês e ano", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-01-10", 5)).toBe("2026-01-15");
  });
});

describe("todayLocal", () => {
  it("usa componentes locais, não UTC", () => {
    expect(todayLocal(new Date(2026, 11, 31, 23, 30))).toBe("2026-12-31");
    expect(todayLocal(new Date(2026, 0, 1, 0, 5))).toBe("2026-01-01");
  });
});

describe("yearMonthOf / addMonthsToYearMonth", () => {
  it("extrai e soma meses", () => {
    expect(yearMonthOf("2026-12-15")).toBe("2026-12");
    expect(addMonthsToYearMonth("2026-12", 1)).toBe("2027-01");
    expect(addMonthsToYearMonth("2026-01", -1)).toBe("2025-12");
    expect(addMonthsToYearMonth("2026-01", 13)).toBe("2027-02");
    expect(() => addMonthsToYearMonth("2026-13", 1)).toThrow();
    expect(() => addMonthsToYearMonth("2026-1", 1)).toThrow();
  });
});

describe("compareIsoDate", () => {
  it("ordena datas ISO", () => {
    expect(compareIsoDate("2026-01-01", "2026-01-31")).toBe(-1);
    expect(compareIsoDate("2026-02-01", "2026-01-31")).toBe(1);
    expect(compareIsoDate("2026-01-31", "2026-01-31")).toBe(0);
  });
});

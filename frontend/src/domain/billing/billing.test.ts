import { describe, expect, it } from "vitest";
import {
  assertCycle,
  cashMonth,
  installmentPlan,
  invoiceFor,
  invoiceForClosingMonth,
  invoiceForRefMonth,
  scheduleMonthly,
  type Cycle,
} from "./index";

const CYCLE_5_12: Cycle = { closingDay: 5, dueDay: 12 };
const CYCLE_28_5: Cycle = { closingDay: 28, dueDay: 5 };
const CYCLE_31_10: Cycle = { closingDay: 31, dueDay: 10 };
const CYCLE_30_31: Cycle = { closingDay: 30, dueDay: 31 };
const CYCLE_29_8: Cycle = { closingDay: 29, dueDay: 8 };

describe("assertCycle", () => {
  it("aceita dias inteiros em 1..31", () => {
    expect(() => assertCycle(CYCLE_5_12)).not.toThrow();
    expect(() => assertCycle({ closingDay: 1, dueDay: 31 })).not.toThrow();
  });

  it("rejeita 0, 32 e 1.5", () => {
    expect(() => assertCycle({ closingDay: 0, dueDay: 10 })).toThrow(Error);
    expect(() => assertCycle({ closingDay: 5, dueDay: 32 })).toThrow(Error);
    expect(() => assertCycle({ closingDay: 1.5, dueDay: 10 })).toThrow(Error);
  });
});

describe("invoiceFor — tabela de casos", () => {
  const cases: Array<{
    name: string;
    cycle: Cycle;
    purchase: string;
    closingDate: string;
    dueDate: string;
    refMonth: string;
  }> = [
    {
      name: "fechamento 5 / vencimento 12: compra antes do fechamento",
      cycle: CYCLE_5_12,
      purchase: "2026-03-04",
      closingDate: "2026-03-05",
      dueDate: "2026-03-12",
      refMonth: "2026-03",
    },
    {
      name: "fechamento 5 / vencimento 12: compra no dia do fechamento vai para a próxima",
      cycle: CYCLE_5_12,
      purchase: "2026-03-05",
      closingDate: "2026-04-05",
      dueDate: "2026-04-12",
      refMonth: "2026-04",
    },
    {
      name: "fechamento 5 / vencimento 12: virada de ano",
      cycle: CYCLE_5_12,
      purchase: "2026-12-20",
      closingDate: "2027-01-05",
      dueDate: "2027-01-12",
      refMonth: "2027-01",
    },
    {
      name: "fechamento 28 / vencimento 5 (vence no mês seguinte)",
      cycle: CYCLE_28_5,
      purchase: "2026-03-10",
      closingDate: "2026-03-28",
      dueDate: "2026-04-05",
      refMonth: "2026-04",
    },
    {
      name: "fechamento 28 / vencimento 5: virada de ano",
      cycle: CYCLE_28_5,
      purchase: "2026-12-28",
      closingDate: "2027-01-28",
      dueDate: "2027-02-05",
      refMonth: "2027-02",
    },
    {
      name: "fechamento 31 / vencimento 10: compra no último dia de fevereiro já fecha em março",
      cycle: CYCLE_31_10,
      purchase: "2026-02-28",
      closingDate: "2026-03-31",
      dueDate: "2026-04-10",
      refMonth: "2026-04",
    },
    {
      name: "fechamento 31 / vencimento 10: dia anterior ao fechamento clampado",
      cycle: CYCLE_31_10,
      purchase: "2026-02-27",
      closingDate: "2026-02-28",
      dueDate: "2026-03-10",
      refMonth: "2026-03",
    },
    {
      // dueDay > closingDay: o vencimento cai no MESMO mês do fechamento; em abril
      // clampDay(2026, 4, 31) === '2026-04-30', então fecha e vence no mesmo dia.
      name: "fechamento 30 / vencimento 31: clampa o vencimento no mesmo mês",
      cycle: CYCLE_30_31,
      purchase: "2026-04-10",
      closingDate: "2026-04-30",
      dueDate: "2026-04-30",
      refMonth: "2026-04",
    },
  ];

  for (const c of cases) {
    it(c.name, () => {
      expect(invoiceFor(c.purchase, c.cycle)).toEqual({
        refMonth: c.refMonth,
        closingDate: c.closingDate,
        dueDate: c.dueDate,
      });
    });
  }
});

describe("invoiceForClosingMonth", () => {
  it("vence no mês seguinte quando dueDay <= closingDay", () => {
    expect(invoiceForClosingMonth("2026-03", CYCLE_28_5)).toEqual({
      refMonth: "2026-04",
      closingDate: "2026-03-28",
      dueDate: "2026-04-05",
    });
  });

  it("vence no mesmo mês quando dueDay > closingDay", () => {
    expect(invoiceForClosingMonth("2026-04", CYCLE_30_31)).toEqual({
      refMonth: "2026-04",
      closingDate: "2026-04-30",
      dueDate: "2026-04-30",
    });
  });
});

describe("invoiceForRefMonth é a inversa de invoiceFor", () => {
  const dates = [
    "2026-01-01",
    "2026-01-31",
    "2026-02-28",
    "2026-04-30",
    "2026-07-15",
    "2026-12-28",
    "2027-01-05",
  ];
  const cycles = [CYCLE_5_12, CYCLE_28_5, CYCLE_31_10, CYCLE_30_31, CYCLE_29_8];

  for (const cycle of cycles) {
    for (const date of dates) {
      it(`fechamento ${cycle.closingDay} / vencimento ${cycle.dueDay}: ${date}`, () => {
        const invoice = invoiceFor(date, cycle);
        expect(invoiceForRefMonth(invoice.refMonth, cycle)).toEqual(invoice);
      });
    }
  }
});

describe("scheduleMonthly", () => {
  it("não pula fatura quando o clamp encurta a data (fechamento 29 / vencimento 8)", () => {
    const occurrences = scheduleMonthly("2026-01-28", 3, CYCLE_29_8);

    expect(occurrences.map((o) => o.refMonth)).toEqual(["2026-02", "2026-03", "2026-04"]);
    expect(occurrences.map((o) => o.date)).toEqual(["2026-01-28", "2026-02-28", "2026-03-28"]);
    expect(occurrences.map((o) => o.dueDate)).toEqual([
      "2026-02-08",
      "2026-03-08",
      "2026-04-08",
    ]);
    expect(occurrences.map((o) => o.index)).toEqual([1, 2, 3]);
  });

  it("sem ciclo devolve dueDate e refMonth nulos", () => {
    const occurrences = scheduleMonthly("2026-01-31", 3, null);
    expect(occurrences.map((o) => o.date)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(occurrences.every((o) => o.dueDate === null && o.refMonth === null)).toBe(true);
  });

  it("lança erro para count < 1", () => {
    expect(() => scheduleMonthly("2026-01-01", 0, null)).toThrow(Error);
    expect(() => scheduleMonthly("2026-01-01", -2, null)).toThrow(Error);
  });
});

describe("installmentPlan", () => {
  it("sem ciclo usa vencimento +5 dias e valores do splitInstallments", () => {
    const parcels = installmentPlan(10000, 3, "2026-01-31", null);

    expect(parcels.map((p) => p.date)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(parcels.map((p) => p.dueDate)).toEqual([
      "2026-02-05",
      "2026-03-05",
      "2026-04-05",
    ]);
    expect(parcels.map((p) => p.refMonth)).toEqual([null, null, null]);
    expect(parcels.map((p) => p.number)).toEqual([1, 2, 3]);
    expect(parcels.map((p) => p.total)).toEqual([3, 3, 3]);
    expect(parcels.map((p) => p.amountCents)).toEqual([3333, 3333, 3334]);
  });

  it("com ciclo mantém faturas consecutivas e soma igual ao total", () => {
    const parcels = installmentPlan(10000, 3, "2026-01-28", CYCLE_29_8);

    expect(parcels.map((p) => p.refMonth)).toEqual(["2026-02", "2026-03", "2026-04"]);
    expect(parcels.map((p) => p.dueDate)).toEqual([
      "2026-02-08",
      "2026-03-08",
      "2026-04-08",
    ]);
    expect(parcels.reduce((sum, p) => sum + p.amountCents, 0)).toBe(10000);
  });
});

describe("cashMonth", () => {
  const creditCycle = { type: "credit_card", closing_day: 5, due_day: 12 };

  it("cartão com due_date usa o mês do vencimento", () => {
    expect(cashMonth({ date: "2026-03-30", due_date: "2026-04-12" }, creditCycle)).toBe(
      "2026-04",
    );
  });

  it("cartão sem due_date usa a fatura da compra", () => {
    expect(cashMonth({ date: "2026-03-30", due_date: null }, creditCycle)).toBe("2026-04");
  });

  it("pix usa o mês da data", () => {
    expect(
      cashMonth(
        { date: "2026-03-30", due_date: null },
        { type: "pix", closing_day: 5, due_day: 12 },
      ),
    ).toBe("2026-03");
  });

  it("cartão sem ciclo usa o mês da data", () => {
    expect(
      cashMonth(
        { date: "2026-03-30", due_date: null },
        { type: "credit_card", closing_day: null, due_day: null },
      ),
    ).toBe("2026-03");
  });

  it("sem método usa o mês da data", () => {
    expect(cashMonth({ date: "2026-03-30", due_date: null }, null)).toBe("2026-03");
  });
});

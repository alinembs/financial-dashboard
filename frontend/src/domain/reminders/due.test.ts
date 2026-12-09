import { describe, expect, it } from "vitest";
import { selectDueReminders, shouldNotify, type RemindersInput } from "./index";

const TODAY = "2026-03-10";

/** Entrada vazia, com cada tabela sobrescrita pelo teste. */
function input(overrides: Partial<RemindersInput> = {}): RemindersInput {
  return { invoices: [], physicalDebtors: [], legalDebtors: [], ...overrides };
}

function invoice(id: string, due: string, isPaid = false, pm: string | null = "pm1") {
  return { id, payment_method_id: pm, due_date: due, is_paid: isPaid };
}

function physical(id: string, due: string | null, status = "active") {
  return { id, name: `Devedor ${id}`, due_date: due, status };
}

function legal(id: string, nextDue: string | null, status = "active") {
  return { id, institution_name: `Banco ${id}`, next_due_date: nextDue, status };
}

describe("selectDueReminders — faturas", () => {
  it("inclui fatura em aberto dentro da antecedência e monta a chave", () => {
    const reminders = selectDueReminders(input({ invoices: [invoice("inv1", "2026-03-12")] }), TODAY, 3);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({
      key: "invoice:inv1:2026-03-12",
      kind: "invoice",
      url: "/invoices",
      overdue: false,
    });
    expect(reminders[0].title).toContain("a vencer");
    expect(reminders[0].body.length).toBeGreaterThan(0);
  });

  it("respeita o limite exato de N dias", () => {
    const within = selectDueReminders(input({ invoices: [invoice("a", "2026-03-13")] }), TODAY, 3);
    expect(within).toHaveLength(1);
    const beyond = selectDueReminders(input({ invoices: [invoice("a", "2026-03-14")] }), TODAY, 3);
    expect(beyond).toHaveLength(0);
  });

  it("marca como vencida e inclui fatura atrasada em aberto", () => {
    const reminders = selectDueReminders(input({ invoices: [invoice("a", "2026-03-01")] }), TODAY, 3);
    expect(reminders).toHaveLength(1);
    expect(reminders[0].overdue).toBe(true);
    expect(reminders[0].title).toContain("vencida");
    expect(reminders[0].body).toContain("venceu há 9 dias");
  });

  it("ignora fatura paga e data nula/inválida", () => {
    const reminders = selectDueReminders(
      input({
        invoices: [
          invoice("paga", "2026-03-11", true),
          { id: "nula", payment_method_id: null, due_date: null as unknown as string, is_paid: false },
          invoice("ruim", "11/03/2026"),
        ],
      }),
      TODAY,
      3,
    );
    expect(reminders).toHaveLength(0);
  });

  it("usa nome do cartão e total quando informados", () => {
    const reminders = selectDueReminders(
      input({
        invoices: [invoice("a", "2026-03-10")],
        cardNames: { pm1: "Nubank" },
        invoiceTotalsCents: { a: 123456 },
      }),
      TODAY,
      3,
    );
    expect(reminders[0].body).toBe("Cartão Nubank · vence hoje · R$ 1.234,56");
  });
});

describe("selectDueReminders — dívidas", () => {
  it("inclui devedor físico ativo com due_date dentro da janela", () => {
    const reminders = selectDueReminders(
      input({ physicalDebtors: [physical("f1", "2026-03-11")] }),
      TODAY,
      3,
    );
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({
      key: "physical:f1:2026-03-11",
      url: "/debts",
      overdue: false,
    });
  });

  it("ignora devedor físico com status inativo ou due_date nula", () => {
    const reminders = selectDueReminders(
      input({
        physicalDebtors: [physical("a", "2026-03-11", "paid"), physical("b", null)],
      }),
      TODAY,
      3,
    );
    expect(reminders).toHaveLength(0);
  });

  it("inclui dívida jurídica active e defaulted, ignora os demais status e null", () => {
    const active = selectDueReminders(input({ legalDebtors: [legal("l1", "2026-03-12")] }), TODAY, 3);
    expect(active).toHaveLength(1);
    expect(active[0].url).toBe("/debts");

    const defaulted = selectDueReminders(
      input({ legalDebtors: [legal("l2", "2026-03-01", "defaulted")] }),
      TODAY,
      3,
    );
    expect(defaulted).toHaveLength(1);
    expect(defaulted[0].overdue).toBe(true);

    const ignored = selectDueReminders(
      input({
        legalDebtors: [legal("l3", "2026-03-12", "paid"), legal("l4", null), legal("l5", "2026-04-30")],
      }),
      TODAY,
      3,
    );
    expect(ignored).toHaveLength(0);
  });

  it("inclui número da parcela quando disponível", () => {
    const reminders = selectDueReminders(
      input({
        legalDebtors: [
          {
            id: "l1",
            institution_name: "Banco X",
            next_due_date: "2026-03-10",
            status: "active",
            current_installment: 3,
            total_installments: 12,
          },
        ],
      }),
      TODAY,
      3,
    );
    expect(reminders[0].body).toContain("parcela 3/12");
  });
});

describe("selectDueReminders — janela e ordenação", () => {
  it("daysAhead = 0 inclui apenas hoje e o passado", () => {
    const reminders = selectDueReminders(
      input({
        invoices: [invoice("hoje", TODAY), invoice("amanha", "2026-03-11")],
        physicalDebtors: [physical("atras", "2026-03-05")],
      }),
      TODAY,
      0,
    );
    expect(reminders.map((r) => r.key)).toEqual([
      "physical:atras:2026-03-05",
      `invoice:hoje:${TODAY}`,
    ]);
  });

  it("ordena por vencimento", () => {
    const reminders = selectDueReminders(
      input({
        invoices: [invoice("b", "2026-03-12"), invoice("a", "2026-03-11")],
        physicalDebtors: [physical("c", "2026-03-11")],
      }),
      TODAY,
      3,
    );
    expect(reminders.map((r) => r.key)).toEqual([
      "invoice:a:2026-03-11",
      "physical:c:2026-03-11",
      "invoice:b:2026-03-12",
    ]);
  });

  it("aceita entrada vazia e rejeita data de referência inválida", () => {
    expect(selectDueReminders(input(), TODAY, 3)).toEqual([]);
    expect(() => selectDueReminders(input(), "10/03/2026", 3)).toThrow(Error);
  });
});

describe("shouldNotify", () => {
  it("libera quando não há registro", () => {
    expect(shouldNotify("invoice:a:2026-03-10", {}, TODAY)).toBe(true);
    expect(shouldNotify("invoice:a:2026-03-10", null, TODAY)).toBe(true);
    expect(shouldNotify("invoice:a:2026-03-10", undefined, TODAY)).toBe(true);
  });

  it("bloqueia no mesmo dia e libera no dia seguinte", () => {
    const log = { "invoice:a:2026-03-10": TODAY };
    expect(shouldNotify("invoice:a:2026-03-10", log, TODAY)).toBe(false);
    expect(shouldNotify("invoice:a:2026-03-10", log, "2026-03-11")).toBe(true);
  });

  it("não afeta outras chaves e rejeita chave vazia", () => {
    const log = { "invoice:a:2026-03-10": TODAY };
    expect(shouldNotify("invoice:b:2026-03-10", log, TODAY)).toBe(true);
    expect(shouldNotify("", log, TODAY)).toBe(false);
  });
});

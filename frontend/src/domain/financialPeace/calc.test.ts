import { describe, expect, it } from "vitest";
import { calcularPazFinanceira } from "./index";

describe("calcularPazFinanceira — recomendações e aporte", () => {
  it("R=500000: tetos, ideal, metas e sobra mínima", () => {
    const r = calcularPazFinanceira({ receitaMensalCents: 500000 });

    expect(r.recomendacoes).toEqual({
      tetoGastosFixosCents: 250000,
      tetoFinanciamentoCents: 150000,
      investimentoMensalIdealCents: 100000,
      metaReservaCents: 3000000,
      metaPatrimonioCents: 100000000,
      tetoOutrosGastosFixosCents: 250000,
      sobraMinimaGastosVariaveisCents: 150000,
    });
    expect(r.gastosFixosTotaisCents).toBe(0);
    expect(r.aporte).toEqual({
      faltaReservaCents: 3000000,
      aporteReservaCents: 100000,
      aporteLongoPrazoCents: 0,
    });
  });

  it("R=500000 e reserva 2950000: falta 50000 e aporte dividido", () => {
    const r = calcularPazFinanceira({
      receitaMensalCents: 500000,
      reservaEmergenciaAtualCents: 2950000,
    });

    expect(r.aporte).toEqual({
      faltaReservaCents: 50000,
      aporteReservaCents: 50000,
      aporteLongoPrazoCents: 50000,
    });
    expect(r.diagnostico.reserva.faltaCents).toBe(50000);
    expect(r.diagnostico.reserva.mesesParaCompletarSemRendimento).toBe(1);
  });

  it("R=500000 com reserva completa: aporteReserva 0, longoPrazo 100000, meses 0", () => {
    const r = calcularPazFinanceira({
      receitaMensalCents: 500000,
      reservaEmergenciaAtualCents: 3000000,
    });

    expect(r.aporte).toEqual({
      faltaReservaCents: 0,
      aporteReservaCents: 0,
      aporteLongoPrazoCents: 100000,
    });
    expect(r.diagnostico.reserva.mesesParaCompletarSemRendimento).toBe(0);
    expect(r.diagnostico.reserva.progresso).toBe(1);
  });

  it("R=500000, outros fixos 120000 e parcela 160000: excessos e tetos", () => {
    const r = calcularPazFinanceira({
      receitaMensalCents: 500000,
      gastosFixosSemFinanciamentoCents: 120000,
      parcelaFinanciamentoCents: 160000,
    });

    expect(r.gastosFixosTotaisCents).toBe(280000);
    expect(r.recomendacoes.tetoOutrosGastosFixosCents).toBe(90000);
    expect(r.diagnostico.gastosFixos).toMatchObject({
      atualCents: 280000,
      excessoCents: 30000,
      dentroDoTeto: false,
    });
    expect(r.diagnostico.financiamento).toMatchObject({
      atualCents: 160000,
      excessoCents: 10000,
      dentroDoTeto: false,
      percentualReceita: 0.32,
    });
  });

  it("mesesParaCompletarSemRendimento usa ceil e null quando ideal é 0", () => {
    const r = calcularPazFinanceira({
      receitaMensalCents: 500000,
      reservaEmergenciaAtualCents: 2700000,
    });
    expect(r.diagnostico.reserva.faltaCents).toBe(300000);
    expect(r.diagnostico.reserva.mesesParaCompletarSemRendimento).toBe(3);

    const tiny = calcularPazFinanceira({ receitaMensalCents: 1 });
    expect(tiny.diagnostico.reserva.mesesParaCompletarSemRendimento).toBeNull();
  });
});

describe("calcularPazFinanceira — validação", () => {
  it("rejeita receita <= 0, não inteira e não finita", () => {
    expect(() => calcularPazFinanceira({ receitaMensalCents: 0 })).toThrow();
    expect(() => calcularPazFinanceira({ receitaMensalCents: -100 })).toThrow();
    expect(() => calcularPazFinanceira({ receitaMensalCents: 100.5 })).toThrow();
    expect(() => calcularPazFinanceira({ receitaMensalCents: Number.NaN })).toThrow();
    expect(() => calcularPazFinanceira({ receitaMensalCents: Infinity })).toThrow();
  });

  it("rejeita cada opcional negativo ou não inteiro", () => {
    const fields = [
      "gastosFixosSemFinanciamentoCents",
      "parcelaFinanciamentoCents",
      "investimentoMensalAtualCents",
      "reservaEmergenciaAtualCents",
      "patrimonioInvestidoAtualCents",
    ] as const;

    for (const field of fields) {
      expect(() =>
        calcularPazFinanceira({ receitaMensalCents: 500000, [field]: -1 }),
      ).toThrow();
      expect(() =>
        calcularPazFinanceira({ receitaMensalCents: 500000, [field]: 10.5 }),
      ).toThrow();
    }
  });
});

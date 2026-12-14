/**
 * Cálculo puro da Paz Financeira. Dinheiro sempre em centavos inteiros.
 *
 * Regras (R = receita mensal):
 * - teto de gastos fixos = 50% de R
 * - teto de financiamento = 30% de R
 * - investimento mensal ideal = 20% de R
 * - meta de reserva = 6 × R; meta de patrimônio = 200 × R
 */

import type {
  FinancialPeaceInput,
  FinancialPeaceResultado,
} from "./types";

function assertCents(value: number, label: string, opts: { positive?: boolean } = {}): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`${label} deve ser inteiro em centavos: ${String(value)}`);
  }
  if (opts.positive ? value <= 0 : value < 0) {
    throw new Error(
      opts.positive
        ? `${label} deve ser maior que zero: ${value}`
        : `${label} não pode ser negativo: ${value}`,
    );
  }
  return value;
}

function optionalCents(value: number | undefined, label: string): number {
  if (value === undefined) return 0;
  return assertCents(value, label);
}

export function calcularPazFinanceira(input: FinancialPeaceInput): FinancialPeaceResultado {
  const R = assertCents(input.receitaMensalCents, "receitaMensalCents", { positive: true });
  const gastosFixosSemFinanciamento = optionalCents(
    input.gastosFixosSemFinanciamentoCents,
    "gastosFixosSemFinanciamentoCents",
  );
  const parcela = optionalCents(input.parcelaFinanciamentoCents, "parcelaFinanciamentoCents");
  const investimentoAtual = optionalCents(
    input.investimentoMensalAtualCents,
    "investimentoMensalAtualCents",
  );
  const reserva = optionalCents(
    input.reservaEmergenciaAtualCents,
    "reservaEmergenciaAtualCents",
  );
  const patrimonio = optionalCents(
    input.patrimonioInvestidoAtualCents,
    "patrimonioInvestidoAtualCents",
  );

  const tetoGastosFixosCents = Math.round((R * 5) / 10);
  const tetoFinanciamentoCents = Math.round((R * 3) / 10);
  const investimentoMensalIdealCents = Math.round((R * 2) / 10);
  const metaReservaCents = 6 * R;
  const metaPatrimonioCents = 200 * R;

  const gastosFixosTotaisCents = gastosFixosSemFinanciamento + parcela;

  const faltaReservaCents = Math.max(0, metaReservaCents - reserva);
  const aporteReservaCents = Math.min(investimentoMensalIdealCents, faltaReservaCents);
  const aporteLongoPrazoCents = investimentoMensalIdealCents - aporteReservaCents;

  const faltaPatrimonioCents = Math.max(0, metaPatrimonioCents - patrimonio);

  const mesesParaCompletarSemRendimento =
    faltaReservaCents === 0
      ? 0
      : investimentoMensalIdealCents > 0
        ? Math.ceil(faltaReservaCents / investimentoMensalIdealCents)
        : null;

  return {
    recomendacoes: {
      tetoGastosFixosCents,
      tetoFinanciamentoCents,
      investimentoMensalIdealCents,
      metaReservaCents,
      metaPatrimonioCents,
      tetoOutrosGastosFixosCents: Math.max(0, tetoGastosFixosCents - parcela),
      sobraMinimaGastosVariaveisCents:
        R - tetoGastosFixosCents - investimentoMensalIdealCents,
    },
    gastosFixosTotaisCents,
    aporte: {
      faltaReservaCents,
      aporteReservaCents,
      aporteLongoPrazoCents,
    },
    diagnostico: {
      gastosFixos: {
        atualCents: gastosFixosTotaisCents,
        percentualReceita: gastosFixosTotaisCents / R,
        excessoCents: Math.max(0, gastosFixosTotaisCents - tetoGastosFixosCents),
        dentroDoTeto: gastosFixosTotaisCents <= tetoGastosFixosCents,
      },
      financiamento: {
        atualCents: parcela,
        percentualReceita: parcela / R,
        excessoCents: Math.max(0, parcela - tetoFinanciamentoCents),
        dentroDoTeto: parcela <= tetoFinanciamentoCents,
      },
      investimentoMensal: {
        atualCents: investimentoAtual,
        percentualReceita: investimentoAtual / R,
        faltaCents: Math.max(0, investimentoMensalIdealCents - investimentoAtual),
        atingido: investimentoAtual >= investimentoMensalIdealCents,
      },
      reserva: {
        atualCents: reserva,
        progresso: Math.min(1, reserva / metaReservaCents),
        faltaCents: faltaReservaCents,
        mesesParaCompletarSemRendimento,
      },
      patrimonio: {
        atualCents: patrimonio,
        progresso: Math.min(1, patrimonio / metaPatrimonioCents),
        faltaCents: faltaPatrimonioCents,
      },
    },
  };
}

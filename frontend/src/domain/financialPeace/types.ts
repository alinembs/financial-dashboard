/**
 * Tipos do domínio "Paz Financeira" (puros): entrada e saída em centavos
 * inteiros. Nenhuma dependência de DOM, Dexie ou React.
 */

export interface FinancialPeaceInput {
  /** Receita mensal em centavos (obrigatória, > 0). */
  receitaMensalCents: number;
  gastosFixosSemFinanciamentoCents?: number;
  parcelaFinanciamentoCents?: number;
  investimentoMensalAtualCents?: number;
  reservaEmergenciaAtualCents?: number;
  patrimonioInvestidoAtualCents?: number;
}

export interface FinancialPeaceRecomendacoes {
  tetoGastosFixosCents: number;
  tetoFinanciamentoCents: number;
  investimentoMensalIdealCents: number;
  metaReservaCents: number;
  metaPatrimonioCents: number;
  tetoOutrosGastosFixosCents: number;
  sobraMinimaGastosVariaveisCents: number;
}

export interface FinancialPeaceAporte {
  faltaReservaCents: number;
  aporteReservaCents: number;
  aporteLongoPrazoCents: number;
}

export interface FinancialPeaceDiagnosticoGastosFixos {
  atualCents: number;
  percentualReceita: number;
  excessoCents: number;
  dentroDoTeto: boolean;
}

export interface FinancialPeaceDiagnosticoFinanciamento {
  atualCents: number;
  percentualReceita: number;
  excessoCents: number;
  dentroDoTeto: boolean;
}

export interface FinancialPeaceDiagnosticoInvestimentoMensal {
  atualCents: number;
  percentualReceita: number;
  faltaCents: number;
  atingido: boolean;
}

export interface FinancialPeaceDiagnosticoReserva {
  atualCents: number;
  progresso: number;
  faltaCents: number;
  mesesParaCompletarSemRendimento: number | null;
}

export interface FinancialPeaceDiagnosticoPatrimonio {
  atualCents: number;
  progresso: number;
  faltaCents: number;
}

export interface FinancialPeaceDiagnostico {
  gastosFixos: FinancialPeaceDiagnosticoGastosFixos;
  financiamento: FinancialPeaceDiagnosticoFinanciamento;
  investimentoMensal: FinancialPeaceDiagnosticoInvestimentoMensal;
  reserva: FinancialPeaceDiagnosticoReserva;
  patrimonio: FinancialPeaceDiagnosticoPatrimonio;
}

export interface FinancialPeaceResultado {
  recomendacoes: FinancialPeaceRecomendacoes;
  gastosFixosTotaisCents: number;
  aporte: FinancialPeaceAporte;
  diagnostico: FinancialPeaceDiagnostico;
}

/** Campos monetários configuráveis da Paz Financeira (na forma do domínio). */
export type FinancialPeaceField =
  | "receitaMensalCents"
  | "gastosFixosSemFinanciamentoCents"
  | "parcelaFinanciamentoCents"
  | "investimentoMensalAtualCents"
  | "reservaEmergenciaAtualCents"
  | "patrimonioInvestidoAtualCents";

export type FinancialPeaceOrigem = "manual" | "sugerido" | "vazio";

export interface FinancialPeaceEfetivoCampo {
  valorCents: number | null;
  origem: FinancialPeaceOrigem;
}

export type FinancialPeaceEfetivo = Record<FinancialPeaceField, FinancialPeaceEfetivoCampo>;

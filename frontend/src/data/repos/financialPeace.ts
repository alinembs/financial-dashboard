/**
 * Repositório local da Paz Financeira (linha única `financial_peace`,
 * override por campo). Sugestões derivadas dos dados do app:
 * - receita mensal: média dos incomes recebidos nos 3 meses completos anteriores;
 * - parcela de financiamento: soma das parcelas de dívidas jurídicas ativas do
 *   tipo "financing";
 * - patrimônio investido: total poupado em metas ativas (mesma regra do
 *   dashboard).
 */
import { z } from "zod";
import {
  addMonthsToYearMonth,
  sumCents,
  todayLocal,
  yearMonthOf,
} from "../../domain/shared";
import {
  calcularPazFinanceira,
  type FinancialPeaceEfetivo,
  type FinancialPeaceField,
  type FinancialPeaceResultado,
} from "../../domain/financialPeace";
import type { FinanceDB } from "../db";
import type { FinancialPeaceSettings } from "../types";
import { badRequest } from "./errors";

export interface FinancialPeaceSugestoes {
  receitaMensalCents: number | null;
  receitaMesesConsiderados: string[];
  parcelaFinanciamentoCents: number;
  patrimonioInvestidoCents: number;
}

export interface FinancialPeaceView {
  settings: FinancialPeaceSettings;
  sugestoes: FinancialPeaceSugestoes;
  efetivo: FinancialPeaceEfetivo;
  resultado: FinancialPeaceResultado | null;
}

const SETTINGS_ID = "default" as const;

function emptySettings(): FinancialPeaceSettings {
  return {
    id: SETTINGS_ID,
    receita_mensal_cents: null,
    gastos_fixos_sem_financiamento_cents: null,
    parcela_financiamento_cents: null,
    investimento_mensal_atual_cents: null,
    reserva_emergencia_atual_cents: null,
    patrimonio_investido_atual_cents: null,
    updated_at: "",
  };
}

function fieldValue(
  manual: number | null,
  suggested: number | null,
): { valorCents: number | null; origem: "manual" | "sugerido" | "vazio" } {
  if (manual !== null) return { valorCents: manual, origem: "manual" };
  if (suggested !== null) return { valorCents: suggested, origem: "sugerido" };
  return { valorCents: null, origem: "vazio" };
}

async function computeSugestoes(
  db: FinanceDB,
  today: string,
): Promise<FinancialPeaceSugestoes> {
  const currentMonth = yearMonthOf(today);
  const months = [3, 2, 1].map((offset) => addMonthsToYearMonth(currentMonth, -offset));
  const monthSet = new Set(months);

  const [incomes, legalDebtors, savingsGoals] = await Promise.all([
    db.incomes.toArray(),
    db.legal_debtors.toArray(),
    db.savings_goals.toArray(),
  ]);

  const totalsByMonth = new Map<string, number>();
  for (const income of incomes) {
    if (!income.is_received) continue;
    const month = income.received_date.slice(0, 7);
    if (!monthSet.has(month)) continue;
    totalsByMonth.set(month, (totalsByMonth.get(month) ?? 0) + income.amount_cents);
  }

  const receitaMesesConsiderados = months.filter((month) => totalsByMonth.has(month));
  const receitaMensalCents =
    receitaMesesConsiderados.length === 0
      ? null
      : Math.round(
          sumCents(receitaMesesConsiderados.map((month) => totalsByMonth.get(month) ?? 0)) /
            receitaMesesConsiderados.length,
        );

  const parcelaFinanciamentoCents = sumCents(
    legalDebtors
      .filter((debt) => debt.debt_type === "financing" && debt.status === "active")
      .map((debt) => debt.installment_amount_cents),
  );

  const patrimonioInvestidoCents = sumCents(
    savingsGoals
      .filter((goal) => goal.status === "active")
      .map((goal) => goal.current_amount_cents),
  );

  return {
    receitaMensalCents,
    receitaMesesConsiderados,
    parcelaFinanciamentoCents,
    patrimonioInvestidoCents,
  };
}

function buildView(
  settings: FinancialPeaceSettings,
  sugestoes: FinancialPeaceSugestoes,
): FinancialPeaceView {
  const efetivo: FinancialPeaceEfetivo = {
    receitaMensalCents: fieldValue(
      settings.receita_mensal_cents,
      sugestoes.receitaMensalCents,
    ),
    gastosFixosSemFinanciamentoCents: fieldValue(
      settings.gastos_fixos_sem_financiamento_cents,
      null,
    ),
    parcelaFinanciamentoCents: fieldValue(
      settings.parcela_financiamento_cents,
      sugestoes.parcelaFinanciamentoCents,
    ),
    investimentoMensalAtualCents: fieldValue(
      settings.investimento_mensal_atual_cents,
      null,
    ),
    reservaEmergenciaAtualCents: fieldValue(
      settings.reserva_emergencia_atual_cents,
      null,
    ),
    patrimonioInvestidoAtualCents: fieldValue(
      settings.patrimonio_investido_atual_cents,
      sugestoes.patrimonioInvestidoCents,
    ),
  };

  const receita = efetivo.receitaMensalCents.valorCents;
  const resultado =
    receita === null
      ? null
      : calcularPazFinanceira({
          receitaMensalCents: receita,
          gastosFixosSemFinanciamentoCents:
            efetivo.gastosFixosSemFinanciamentoCents.valorCents ?? 0,
          parcelaFinanciamentoCents: efetivo.parcelaFinanciamentoCents.valorCents ?? 0,
          investimentoMensalAtualCents:
            efetivo.investimentoMensalAtualCents.valorCents ?? 0,
          reservaEmergenciaAtualCents:
            efetivo.reservaEmergenciaAtualCents.valorCents ?? 0,
          patrimonioInvestidoAtualCents:
            efetivo.patrimonioInvestidoAtualCents.valorCents ?? 0,
        });

  return { settings, sugestoes, efetivo, resultado };
}

export async function getFinancialPeace(
  db: FinanceDB,
  today: string = todayLocal(),
): Promise<FinancialPeaceView> {
  const [stored, sugestoes] = await Promise.all([
    db.financial_peace.get(SETTINGS_ID),
    computeSugestoes(db, today),
  ]);
  return buildView(stored ?? emptySettings(), sugestoes);
}

const patchSchema = z.object({
  receita_mensal_cents: z.number().finite().int().positive().nullable().optional(),
  gastos_fixos_sem_financiamento_cents: z.number().finite().int().min(0).nullable().optional(),
  parcela_financiamento_cents: z.number().finite().int().min(0).nullable().optional(),
  investimento_mensal_atual_cents: z.number().finite().int().min(0).nullable().optional(),
  reserva_emergencia_atual_cents: z.number().finite().int().min(0).nullable().optional(),
  patrimonio_investido_atual_cents: z.number().finite().int().min(0).nullable().optional(),
});

export type FinancialPeacePatch = z.infer<typeof patchSchema>;

export async function saveFinancialPeace(
  db: FinanceDB,
  patch: unknown,
  today: string = todayLocal(),
): Promise<FinancialPeaceView> {
  const parsed = patchSchema.safeParse(patch ?? {});
  if (!parsed.success) throw badRequest("Dados inválidos", parsed.error.issues);
  const input = parsed.data;

  const current = (await db.financial_peace.get(SETTINGS_ID)) ?? emptySettings();
  const next: FinancialPeaceSettings = {
    ...current,
    id: SETTINGS_ID,
    updated_at: new Date().toISOString(),
  };

  const columns: Array<keyof FinancialPeacePatch> = [
    "receita_mensal_cents",
    "gastos_fixos_sem_financiamento_cents",
    "parcela_financiamento_cents",
    "investimento_mensal_atual_cents",
    "reserva_emergencia_atual_cents",
    "patrimonio_investido_atual_cents",
  ];
  for (const column of columns) {
    if (input[column] !== undefined) {
      next[column] = input[column] as number | null;
    }
  }

  await db.financial_peace.put(next);
  const sugestoes = await computeSugestoes(db, today);
  return buildView(next, sugestoes);
}

export type { FinancialPeaceField };

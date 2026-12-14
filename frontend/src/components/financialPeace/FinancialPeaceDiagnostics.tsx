import { MetricCard } from "@/components/MetricCard";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { fmtBRL } from "@/lib/format";
import type { FinancialPeaceResultado } from "@/types";

interface FinancialPeaceDiagnosticsProps {
  resultado: FinancialPeaceResultado | null;
}

function formatPercent(ratio: number): string {
  return `${(ratio * 100).toFixed(1).replace(".", ",")}%`;
}

export function FinancialPeaceDiagnostics({ resultado }: FinancialPeaceDiagnosticsProps) {
  if (!resultado) {
    return (
      <section className="brut-card p-6 text-center">
        <p className="font-display text-base font-bold uppercase text-text-primary">
          Informe sua receita mensal
        </p>
        <p className="mt-2 text-sm text-text-muted">
          Preencha a receita mensal no formulário acima (ou registre receitas recebidas nos últimos
          meses) para calcular seus tetos de gastos, metas de reserva e diagnóstico de referência.
        </p>
      </section>
    );
  }

  const { recomendacoes, aporte, diagnostico } = resultado;

  const gastosFixosPctBar =
    recomendacoes.tetoGastosFixosCents > 0
      ? Math.min(
          100,
          (diagnostico.gastosFixos.atualCents / recomendacoes.tetoGastosFixosCents) * 100,
        )
      : 0;

  const financiamentoPctBar =
    recomendacoes.tetoFinanciamentoCents > 0
      ? Math.min(
          100,
          (diagnostico.financiamento.atualCents / recomendacoes.tetoFinanciamentoCents) * 100,
        )
      : 0;

  const investimentoPctBar =
    recomendacoes.investimentoMensalIdealCents > 0
      ? Math.min(
          100,
          (diagnostico.investimentoMensal.atualCents / recomendacoes.investimentoMensalIdealCents) *
            100,
        )
      : 0;

  const mesesReserva = diagnostico.reserva.mesesParaCompletarSemRendimento;
  const totalAporte = recomendacoes.investimentoMensalIdealCents;
  const reservaSharePct =
    totalAporte > 0
      ? Math.min(100, Math.round((aporte.aporteReservaCents / totalAporte) * 100))
      : 0;

  return (
    <div className="space-y-5">
      {/* Tetos e metas de referência */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <MetricCard
          label="Teto gastos fixos"
          value={recomendacoes.tetoGastosFixosCents / 100}
          sub={`50% · outros até ${fmtBRL(recomendacoes.tetoOutrosGastosFixosCents / 100)}`}
        />
        <MetricCard
          label="Teto financiamento"
          value={recomendacoes.tetoFinanciamentoCents / 100}
          sub="Até 30% da receita"
        />
        <MetricCard
          label="Investimento ideal"
          value={recomendacoes.investimentoMensalIdealCents / 100}
          accent="yellow"
          sub="20% da receita"
        />
        <MetricCard
          label="Sobra p/ variáveis"
          value={recomendacoes.sobraMinimaGastosVariaveisCents / 100}
          sub="30% mínimos livres"
        />
        <div className="md:col-span-2">
          <MetricCard
            label="Meta da reserva (6x)"
            value={recomendacoes.metaReservaCents / 100}
            sub="6 meses de receita"
          />
        </div>
        <div className="md:col-span-2">
          <MetricCard
            label="Meta de patrimônio (200x)"
            value={recomendacoes.metaPatrimonioCents / 100}
            sub="200 meses de receita"
          />
        </div>
      </div>

      {/* 5 blocos de indicador */}
      <section className="brut-card p-4 md:p-5 space-y-5">
        <h2 className="font-display text-xs font-bold uppercase tracking-wider text-text-muted">
          Diagnóstico por indicador
        </h2>

        <div className="space-y-4">
          <IndicatorBlock
            title="Gastos fixos"
            atualCents={diagnostico.gastosFixos.atualCents}
            refCents={recomendacoes.tetoGastosFixosCents}
            refLabel="teto 50%"
            percentLabel={`${formatPercent(diagnostico.gastosFixos.percentualReceita)} da receita`}
            statusText={
              diagnostico.gastosFixos.excessoCents > 0
                ? `Excesso de ${fmtBRL(diagnostico.gastosFixos.excessoCents / 100)}`
                : "Dentro do teto"
            }
            statusTone={diagnostico.gastosFixos.excessoCents > 0 ? "alert" : "ok"}
            barValue={gastosFixosPctBar}
            overdue={diagnostico.gastosFixos.excessoCents > 0}
          />

          <IndicatorBlock
            title="Financiamento"
            atualCents={diagnostico.financiamento.atualCents}
            refCents={recomendacoes.tetoFinanciamentoCents}
            refLabel="teto 30%"
            percentLabel={`${formatPercent(diagnostico.financiamento.percentualReceita)} da receita`}
            statusText={
              diagnostico.financiamento.excessoCents > 0
                ? `Excesso de ${fmtBRL(diagnostico.financiamento.excessoCents / 100)}`
                : "Dentro do teto"
            }
            statusTone={diagnostico.financiamento.excessoCents > 0 ? "alert" : "ok"}
            barValue={financiamentoPctBar}
            overdue={diagnostico.financiamento.excessoCents > 0}
          />

          <IndicatorBlock
            title="Investimento mensal"
            atualCents={diagnostico.investimentoMensal.atualCents}
            refCents={recomendacoes.investimentoMensalIdealCents}
            refLabel="ideal 20%"
            percentLabel={`${formatPercent(diagnostico.investimentoMensal.percentualReceita)} da receita`}
            statusText={
              diagnostico.investimentoMensal.faltaCents > 0
                ? `Falta ${fmtBRL(diagnostico.investimentoMensal.faltaCents / 100)}`
                : "Meta atingida"
            }
            statusTone={diagnostico.investimentoMensal.atingido ? "ok" : "neutral"}
            barValue={investimentoPctBar}
            overdue={false}
          />

          <IndicatorBlock
            title="Reserva de emergência"
            atualCents={diagnostico.reserva.atualCents}
            refCents={recomendacoes.metaReservaCents}
            refLabel="meta 6x"
            percentLabel={`${formatPercent(diagnostico.reserva.progresso)} da meta`}
            statusText={
              diagnostico.reserva.faltaCents > 0
                ? `Falta ${fmtBRL(diagnostico.reserva.faltaCents / 100)}`
                : "Meta atingida"
            }
            statusTone={diagnostico.reserva.faltaCents === 0 ? "ok" : "neutral"}
            barValue={diagnostico.reserva.progresso * 100}
            overdue={false}
            extraNote={
              mesesReserva !== null
                ? `${mesesReserva} ${mesesReserva === 1 ? "mês" : "meses"} para completar a reserva (sem rendimento)`
                : undefined
            }
          />

          <IndicatorBlock
            title="Patrimônio investido"
            atualCents={diagnostico.patrimonio.atualCents}
            refCents={recomendacoes.metaPatrimonioCents}
            refLabel="meta 200x"
            percentLabel={`${formatPercent(diagnostico.patrimonio.progresso)} da meta`}
            statusText={
              diagnostico.patrimonio.faltaCents > 0
                ? `Falta ${fmtBRL(diagnostico.patrimonio.faltaCents / 100)}`
                : "Meta atingida"
            }
            statusTone={diagnostico.patrimonio.faltaCents === 0 ? "ok" : "neutral"}
            barValue={diagnostico.patrimonio.progresso * 100}
            overdue={false}
          />
        </div>
      </section>

      {/* Distribuição do aporte */}
      <section className="brut-card p-4 md:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-xs font-bold uppercase tracking-wider text-text-muted">
            Distribuição do aporte
          </h2>
          <span className="money text-xs text-text-muted">
            Referência mensal: {fmtBRL(totalAporte / 100)}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="border-2 border-border-brut bg-bg-base p-3">
            <p className="font-display text-[11px] font-bold uppercase text-text-muted">
              Para reserva de emergência
            </p>
            <p className="money mt-1 text-lg font-bold text-text-primary">
              {fmtBRL(aporte.aporteReservaCents / 100)}
            </p>
            {aporte.faltaReservaCents > 0 && (
              <p className="mt-0.5 text-xs text-text-muted">
                Faltam {fmtBRL(aporte.faltaReservaCents / 100)} para completar
              </p>
            )}
          </div>

          <div className="border-2 border-border-brut bg-bg-base p-3">
            <p className="font-display text-[11px] font-bold uppercase text-text-muted">
              Para longo prazo
            </p>
            <p className="money mt-1 text-lg font-bold text-text-primary">
              {fmtBRL(aporte.aporteLongoPrazoCents / 100)}
            </p>
            <p className="mt-0.5 text-xs text-text-muted">
              {aporte.faltaReservaCents === 0
                ? "100% direcionado ao longo prazo"
                : "Excedente após priorizar a reserva"}
            </p>
          </div>
        </div>

        <div
          className="h-3 w-full border-2 border-border-brut bg-bg-track flex overflow-hidden"
          aria-label={`Distribuição do aporte: ${reservaSharePct}% reserva, ${100 - reservaSharePct}% longo prazo`}
        >
          <div className="h-full bg-accent-yellow" style={{ width: `${reservaSharePct}%` }} />
          <div className="h-full bg-accent-ok" style={{ width: `${100 - reservaSharePct}%` }} />
        </div>
      </section>
    </div>
  );
}

function IndicatorBlock({
  title,
  atualCents,
  refCents,
  refLabel,
  percentLabel,
  statusText,
  statusTone,
  barValue,
  overdue,
  extraNote,
}: {
  title: string;
  atualCents: number;
  refCents: number;
  refLabel: string;
  percentLabel: string;
  statusText: string;
  statusTone: "ok" | "alert" | "neutral";
  barValue: number;
  overdue: boolean;
  extraNote?: string;
}) {
  const statusColor =
    statusTone === "ok"
      ? "text-accent-ok"
      : statusTone === "alert"
        ? "text-accent-red"
        : "text-text-muted";

  return (
    <div className="border-2 border-border-brut bg-bg-base p-3.5 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-display text-sm font-bold uppercase text-text-primary">{title}</span>
        <span className={`font-display text-xs font-bold uppercase ${statusColor}`}>
          {statusText}
        </span>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <span className="money text-text-primary">
          {fmtBRL(atualCents / 100)}{" "}
          <span className="text-text-muted font-normal">
            × {fmtBRL(refCents / 100)} ({refLabel})
          </span>
        </span>
        <span className="money text-text-muted">{percentLabel}</span>
      </div>

      <ProgressBar value={barValue} overdue={overdue} />

      {extraNote && <p className="text-xs text-text-muted">{extraNote}</p>}
    </div>
  );
}

import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { fmtBRL } from "@/lib/format";
import type { FinancialPeaceView } from "@/types";

export function FinancialPeaceCard() {
  const peaceQ = useQuery({
    queryKey: ["financial-peace"],
    queryFn: async () => (await api.get<FinancialPeaceView>("/financial-peace")).data,
    staleTime: 0,
  });

  const resultado = peaceQ.data?.resultado ?? null;

  return (
    <section className="brut-card p-4 md:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-xs font-bold uppercase tracking-wider text-text-muted">
          Paz financeira
        </h2>
        <Link
          to="/paz-financeira"
          className="font-display text-xs font-bold uppercase underline text-text-primary"
        >
          Ver detalhes
        </Link>
      </div>

      {peaceQ.isLoading ? (
        <div className="mt-3.5 space-y-2">
          <div className="brut-skeleton h-5 w-full" />
          <div className="brut-skeleton h-5 w-full" />
          <div className="brut-skeleton h-5 w-3/4" />
        </div>
      ) : !resultado ? (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-text-muted">
            Informe sua receita mensal para ver seus tetos e metas de referência.
          </p>
          <Link to="/paz-financeira" className="brut-btn-primary text-xs">
            Configure sua receita
          </Link>
        </div>
      ) : (
        <ul className="mt-3.5 divide-y divide-border-brut/30 text-sm">
          <StatusRow
            label="Gastos fixos"
            status={resultado.diagnostico.gastosFixos.dentroDoTeto ? "Dentro" : "Acima"}
            tone={resultado.diagnostico.gastosFixos.dentroDoTeto ? "ok" : "alert"}
          />
          <StatusRow
            label="Financiamento"
            status={resultado.diagnostico.financiamento.dentroDoTeto ? "Dentro" : "Acima"}
            tone={resultado.diagnostico.financiamento.dentroDoTeto ? "ok" : "alert"}
          />
          <StatusRow
            label="Investimento mensal"
            status={
              resultado.diagnostico.investimentoMensal.atingido
                ? "Atingido"
                : `Falta ${fmtBRL(resultado.diagnostico.investimentoMensal.faltaCents / 100)}`
            }
            tone={resultado.diagnostico.investimentoMensal.atingido ? "ok" : "neutral"}
          />
          <StatusRow
            label="Reserva de emergência"
            status={`${Math.round(resultado.diagnostico.reserva.progresso * 100)}%`}
            tone={resultado.diagnostico.reserva.progresso >= 1 ? "ok" : "neutral"}
          />
          <StatusRow
            label="Patrimônio investido"
            status={`${Math.round(resultado.diagnostico.patrimonio.progresso * 100)}%`}
            tone={resultado.diagnostico.patrimonio.progresso >= 1 ? "ok" : "neutral"}
          />
        </ul>
      )}
    </section>
  );
}

function StatusRow({
  label,
  status,
  tone,
}: {
  label: string;
  status: string;
  tone: "ok" | "alert" | "neutral";
}) {
  const toneClass =
    tone === "ok" ? "text-accent-ok" : tone === "alert" ? "text-accent-red" : "text-text-primary";

  return (
    <li className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
      <span className="font-display font-bold text-text-primary">{label}</span>
      <span className={`money text-xs sm:text-sm font-semibold whitespace-nowrap ${toneClass}`}>
        {status}
      </span>
    </li>
  );
}

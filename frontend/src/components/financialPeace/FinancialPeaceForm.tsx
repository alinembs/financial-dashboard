import { useEffect, useState, type FormEvent } from "react";
import { fmtBRL } from "@/lib/format";
import type {
  FinancialPeaceEfetivoCampo,
  FinancialPeaceSettings,
  FinancialPeaceSugestoes,
  FinancialPeaceView,
} from "@/types";

export type FinancialPeacePatchKey =
  | "receita_mensal_cents"
  | "gastos_fixos_sem_financiamento_cents"
  | "parcela_financiamento_cents"
  | "investimento_mensal_atual_cents"
  | "reserva_emergencia_atual_cents"
  | "patrimonio_investido_atual_cents";

export type FinancialPeacePatchPayload = Partial<Record<FinancialPeacePatchKey, number | null>>;

type DraftMap = Record<FinancialPeacePatchKey, string>;

interface FinancialPeaceFormProps {
  view: FinancialPeaceView;
  isSaving: boolean;
  error: unknown;
  onSave: (payload: FinancialPeacePatchPayload) => void;
  onUseSuggested: (field: FinancialPeacePatchKey) => void;
}

function centsToInputValue(cents: number | null): string {
  if (cents === null) return "";
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

function settingsToDraft(settings: FinancialPeaceSettings): DraftMap {
  return {
    receita_mensal_cents: centsToInputValue(settings.receita_mensal_cents),
    gastos_fixos_sem_financiamento_cents: centsToInputValue(
      settings.gastos_fixos_sem_financiamento_cents,
    ),
    parcela_financiamento_cents: centsToInputValue(settings.parcela_financiamento_cents),
    investimento_mensal_atual_cents: centsToInputValue(settings.investimento_mensal_atual_cents),
    reserva_emergencia_atual_cents: centsToInputValue(settings.reserva_emergencia_atual_cents),
    patrimonio_investido_atual_cents: centsToInputValue(settings.patrimonio_investido_atual_cents),
  };
}

function inputToCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Math.round(parsed * 100);
}

function formatYearMonth(ym: string): string {
  const [y, m] = ym.split("-");
  if (!y || !m) return ym;
  return `${m}/${y}`;
}

function extractErrorMessage(error: unknown): string | null {
  if (!error) return null;
  const errObj = error as {
    response?: { status?: number; data?: { message?: string } };
    message?: string;
  };
  if (errObj.response?.status === 400) {
    return errObj.response.data?.message || "Dados inválidos. Verifique os valores informados.";
  }
  return errObj.message || "Não foi possível salvar os dados.";
}

function HybridBadge({
  campo,
  suggestedCents,
  onUseSuggested,
  isSaving,
}: {
  campo: FinancialPeaceEfetivoCampo;
  suggestedCents: number | null;
  onUseSuggested: () => void;
  isSaving: boolean;
}) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      {campo.origem === "manual" ? (
        <span className="border border-border-brut bg-accent-yellow px-1.5 py-0.5 font-display text-[10px] font-bold uppercase text-accent-yellow-fg">
          Editado
        </span>
      ) : campo.origem === "sugerido" ? (
        <span className="border border-border-brut bg-bg-track px-1.5 py-0.5 font-display text-[10px] font-bold uppercase text-text-primary">
          Sugerido dos seus dados
        </span>
      ) : null}

      {suggestedCents !== null ? (
        <span className="text-text-muted">
          Sugerido:{" "}
          <strong className="money text-text-primary">{fmtBRL(suggestedCents / 100)}</strong>
        </span>
      ) : (
        <span className="text-text-muted">Sem sugestão automática</span>
      )}

      {campo.origem === "manual" && suggestedCents !== null && (
        <button
          type="button"
          onClick={onUseSuggested}
          disabled={isSaving}
          className="font-display text-xs font-bold uppercase underline text-text-primary disabled:opacity-50"
        >
          Usar sugerido
        </button>
      )}
    </div>
  );
}

export function FinancialPeaceForm({
  view,
  isSaving,
  error,
  onSave,
  onUseSuggested,
}: FinancialPeaceFormProps) {
  const { settings, sugestoes, efetivo } = view;
  const [draft, setDraft] = useState<DraftMap>(() => settingsToDraft(settings));

  useEffect(() => {
    setDraft(settingsToDraft(settings));
  }, [settings]);

  function setField(key: FinancialPeacePatchKey, value: string) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    onSave({
      receita_mensal_cents: inputToCents(draft.receita_mensal_cents),
      gastos_fixos_sem_financiamento_cents: inputToCents(
        draft.gastos_fixos_sem_financiamento_cents,
      ),
      parcela_financiamento_cents: inputToCents(draft.parcela_financiamento_cents),
      investimento_mensal_atual_cents: inputToCents(draft.investimento_mensal_atual_cents),
      reserva_emergencia_atual_cents: inputToCents(draft.reserva_emergencia_atual_cents),
      patrimonio_investido_atual_cents: inputToCents(draft.patrimonio_investido_atual_cents),
    });
  }

  function handleResetField(field: FinancialPeacePatchKey) {
    setField(field, "");
    onUseSuggested(field);
  }

  const errorMessage = extractErrorMessage(error);
  const mesesLabel = formatMesesConsiderados(sugestoes);

  return (
    <section className="brut-card p-4 md:p-5">
      <div className="mb-4">
        <h2 className="font-display text-xs font-bold uppercase tracking-wider text-text-muted">
          Seus números de referência
        </h2>
        <p className="mt-1 text-xs text-text-muted">
          Campos em branco usam a sugestão automática quando disponível.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="fp-receita"
              className="mb-1 block font-display text-xs font-bold uppercase text-text-muted"
            >
              Receita mensal (R$)
            </label>
            <input
              id="fp-receita"
              type="number"
              step="0.01"
              min="0"
              className="brut-input"
              value={draft.receita_mensal_cents}
              onChange={(e) => setField("receita_mensal_cents", e.target.value)}
              placeholder={
                sugestoes.receitaMensalCents !== null
                  ? (sugestoes.receitaMensalCents / 100).toFixed(2)
                  : "0.00"
              }
            />
            <HybridBadge
              campo={efetivo.receitaMensalCents}
              suggestedCents={sugestoes.receitaMensalCents}
              onUseSuggested={() => handleResetField("receita_mensal_cents")}
              isSaving={isSaving}
            />
            <p className="mt-1 text-xs text-text-muted">{mesesLabel}</p>
          </div>

          <div>
            <label
              htmlFor="fp-gastos-fixos"
              className="mb-1 block font-display text-xs font-bold uppercase text-text-muted"
            >
              Gastos fixos sem financiamento (R$)
            </label>
            <input
              id="fp-gastos-fixos"
              type="number"
              step="0.01"
              min="0"
              className="brut-input"
              value={draft.gastos_fixos_sem_financiamento_cents}
              onChange={(e) => setField("gastos_fixos_sem_financiamento_cents", e.target.value)}
              placeholder="0.00"
            />
          </div>

          <div>
            <label
              htmlFor="fp-financiamento"
              className="mb-1 block font-display text-xs font-bold uppercase text-text-muted"
            >
              Parcela de financiamento (R$)
            </label>
            <input
              id="fp-financiamento"
              type="number"
              step="0.01"
              min="0"
              className="brut-input"
              value={draft.parcela_financiamento_cents}
              onChange={(e) => setField("parcela_financiamento_cents", e.target.value)}
              placeholder={(sugestoes.parcelaFinanciamentoCents / 100).toFixed(2)}
            />
            <HybridBadge
              campo={efetivo.parcelaFinanciamentoCents}
              suggestedCents={sugestoes.parcelaFinanciamentoCents}
              onUseSuggested={() => handleResetField("parcela_financiamento_cents")}
              isSaving={isSaving}
            />
          </div>

          <div>
            <label
              htmlFor="fp-investimento"
              className="mb-1 block font-display text-xs font-bold uppercase text-text-muted"
            >
              Investimento mensal atual (R$)
            </label>
            <input
              id="fp-investimento"
              type="number"
              step="0.01"
              min="0"
              className="brut-input"
              value={draft.investimento_mensal_atual_cents}
              onChange={(e) => setField("investimento_mensal_atual_cents", e.target.value)}
              placeholder="0.00"
            />
          </div>

          <div>
            <label
              htmlFor="fp-reserva"
              className="mb-1 block font-display text-xs font-bold uppercase text-text-muted"
            >
              Reserva de emergência atual (R$)
            </label>
            <input
              id="fp-reserva"
              type="number"
              step="0.01"
              min="0"
              className="brut-input"
              value={draft.reserva_emergencia_atual_cents}
              onChange={(e) => setField("reserva_emergencia_atual_cents", e.target.value)}
              placeholder="0.00"
            />
          </div>

          <div>
            <label
              htmlFor="fp-patrimonio"
              className="mb-1 block font-display text-xs font-bold uppercase text-text-muted"
            >
              Patrimônio investido atual (R$)
            </label>
            <input
              id="fp-patrimonio"
              type="number"
              step="0.01"
              min="0"
              className="brut-input"
              value={draft.patrimonio_investido_atual_cents}
              onChange={(e) => setField("patrimonio_investido_atual_cents", e.target.value)}
              placeholder={(sugestoes.patrimonioInvestidoCents / 100).toFixed(2)}
            />
            <HybridBadge
              campo={efetivo.patrimonioInvestidoAtualCents}
              suggestedCents={sugestoes.patrimonioInvestidoCents}
              onUseSuggested={() => handleResetField("patrimonio_investido_atual_cents")}
              isSaving={isSaving}
            />
          </div>
        </div>

        {errorMessage && (
          <p role="alert" className="font-mono text-xs font-semibold text-accent-red">
            {errorMessage}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          <button
            type="submit"
            disabled={isSaving}
            className="brut-btn-primary w-full sm:w-auto disabled:opacity-60"
          >
            {isSaving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </form>
    </section>
  );
}

function formatMesesConsiderados(sugestoes: FinancialPeaceSugestoes): string {
  if (sugestoes.receitaMesesConsiderados.length === 0) {
    return "Meses considerados: nenhum recebimento nos últimos 3 meses.";
  }
  return `Meses considerados: ${sugestoes.receitaMesesConsiderados
    .map(formatYearMonth)
    .join(", ")}`;
}

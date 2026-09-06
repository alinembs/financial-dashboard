import { useState } from "react";
import { fmtBRL } from "@/lib/format";

interface Props {
  open: boolean;
  monthLabel: string; // ex. "setembro/2026"
  prevLabel: string; // ex. "agosto/2026"
  sobraAnterior: number;
  onUseCarryover: () => void; // SIM etapa 1 → salva normal
  onNewIncome: () => void; // NÃO → etapa 2 → ir p/ receitas
  onSaveAnyway: () => void; // etapa 2 → salvar mesmo assim
  onClose: () => void;
}

export function CarryoverConfirmModal(p: Props) {
  const [step, setStep] = useState<1 | 2>(1);
  if (!p.open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="brut-card w-full max-w-sm p-6 space-y-4">
        {step === 1 ? (
          <>
            <h3 className="font-display text-sm font-bold uppercase">De onde veio?</h3>
            <p className="font-mono text-xs text-text-muted">
              Sem receita nova em {p.monthLabel}. Veio da sobra de {p.prevLabel} (
              {fmtBRL(p.sobraAnterior)})?
            </p>
            <div className="flex gap-2">
              <button
                className="brut-btn-primary flex-1"
                onClick={() => {
                  setStep(1);
                  p.onUseCarryover();
                }}
              >
                Sim, da sobra
              </button>
              <button className="brut-btn-secondary flex-1" onClick={() => setStep(2)}>
                Não
              </button>
            </div>
          </>
        ) : (
          <>
            <h3 className="font-display text-sm font-bold uppercase">É receita nova?</h3>
            <div className="flex flex-col gap-2">
              <button
                className="brut-btn-primary"
                onClick={() => {
                  setStep(1);
                  p.onNewIncome();
                }}
              >
                Adicionar receita
              </button>
              <button
                className="brut-btn-secondary"
                onClick={() => {
                  setStep(1);
                  p.onSaveAnyway();
                }}
              >
                Salvar mesmo assim
              </button>
              <button
                className="brut-btn-secondary"
                onClick={() => {
                  setStep(1);
                  p.onClose();
                }}
              >
                Cancelar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function needsCarryoverConfirm(disponivelMes: number, valor: number): boolean {
  return disponivelMes < valor;
}

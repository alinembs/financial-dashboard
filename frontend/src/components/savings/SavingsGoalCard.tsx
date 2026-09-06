import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { api } from "@/lib/api";
import { fmtBRL, fmtDate } from "@/lib/format";
import { ProgressBar } from "@/components/ui/ProgressBar";
import {
  CarryoverConfirmModal,
  needsCarryoverConfirm,
} from "@/components/ui/CarryoverConfirmModal";
import type { DashboardOverview, SavingsGoal } from "@/types";

interface SavingsGoalCardProps {
  goal: SavingsGoal;
  onOpenHistory: (goal: SavingsGoal) => void;
}

export function SavingsGoalCard({ goal, onOpenHistory }: SavingsGoalCardProps) {
  const qc = useQueryClient();
  const [depositOpen, setDepositOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [toUsable, setToUsable] = useState(true);
  const [carryOpen, setCarryOpen] = useState(false);
  const navigate = useNavigate();
  const monthName = new Date().toLocaleString("pt-BR", { month: "long" });

  // Overview do mês do aporte (receitas_usaveis/sobra_anterior p/ carryover).
  const ym = new Date().toISOString().slice(0, 7);
  const { data: overview } = useQuery({
    queryKey: ["dashboard-summary", ym],
    queryFn: async () =>
      (await api.get<DashboardOverview>("/dashboard/summary", { params: { month: ym } })).data,
    enabled: depositOpen,
    staleTime: 60_000,
  });
  const usaveisMes = overview?.receitas_usaveis ?? 0;
  const sobraAnterior = overview?.sobra_anterior ?? 0;
  const [yNum, mNum] = ym.split("-").map(Number);
  const monthLabel = new Date(yNum, mNum - 1, 1)
    .toLocaleString("pt-BR", { month: "long", year: "numeric" })
    .replace(" de ", "/");
  const prevLabel = new Date(yNum, mNum - 2, 1)
    .toLocaleString("pt-BR", { month: "long", year: "numeric" })
    .replace(" de ", "/");

  const tryDeposit = () => {
    if (needsCarryoverConfirm(usaveisMes, Number(amount))) {
      setCarryOpen(true);
      return;
    }
    depositMut.mutate();
  };

  const depositMut = useMutation({
    mutationFn: () =>
      api.post(`/savings/${goal.id}/deposit`, {
        amount: parseFloat(amount),
        note: note || undefined,
        date: new Date().toISOString().slice(0, 10),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["savings-goals"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setDepositOpen(false);
      setAmount("");
      setNote("");
    },
  });

  const withdrawMut = useMutation({
    mutationFn: () =>
      api.post(`/savings/${goal.id}/withdraw`, {
        amount: parseFloat(amount),
        note: note || undefined,
        date: new Date().toISOString().slice(0, 10),
        to_usable: toUsable,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["savings-goals"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setWithdrawOpen(false);
      setAmount("");
      setNote("");
      setToUsable(true);
    },
  });

  const progress = goal.progress_pct ?? (goal.current_amount / goal.target_amount) * 100;
  const isOverdue =
    !!goal.target_date && new Date(goal.target_date) < new Date() && progress < 100;
  const isCompleted = goal.status === "completed";

  return (
    <>
      <div
        className="brut-card p-4 space-y-3 cursor-pointer hover:-translate-x-0.5 hover:-translate-y-0.5 transition-transform"
        style={{ boxShadow: isCompleted ? "4px 4px 0 #10B981" : "4px 4px 0 #F5D800" }}
        onClick={() => onOpenHistory(goal)}
      >
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xl">{goal.icon || "🐷"}</span>
            <h3 className="font-display font-bold uppercase text-sm tracking-wide">
              {goal.name}
            </h3>
          </div>
          <span
            className={`font-display font-bold uppercase text-[10px] tracking-wider px-2 py-0.5 border ${
              isCompleted
                ? "border-[#10B981] text-[#10B981]"
                : isOverdue
                ? "border-accent-red text-accent-red"
                : "border-text-muted text-text-muted"
            }`}
          >
            {isCompleted ? "Concluída" : isOverdue ? "Atrasada" : "Ativa"}
          </span>
        </div>

        <div className="border-t border-border-brut" />

        {/* Values */}
        <div className="space-y-1">
          <p className="font-mono text-base font-semibold tabular-nums">
            {fmtBRL(goal.current_amount)}{" "}
            <span className="text-text-muted font-normal text-sm">/ {fmtBRL(goal.target_amount)}</span>
          </p>
          <ProgressBar value={progress} overdue={isOverdue} />
          <p className="font-mono text-xs text-text-muted text-right">{progress.toFixed(0)}%</p>
        </div>

        {/* Meta details */}
        <div className="space-y-0.5">
          {goal.target_date && (
            <p className="font-mono text-xs text-text-muted">
              Meta: {fmtDate(goal.target_date)}
            </p>
          )}
          {goal.auto_contribution && goal.auto_amount && (
            <p className="font-mono text-xs text-text-muted">
              Aporte auto: {fmtBRL(goal.auto_amount)}/mês
            </p>
          )}
          {goal.projected_months_to_goal !== undefined && goal.projected_months_to_goal !== null && (
            <p className="font-mono text-xs text-[#10B981]">
              Conclusão prevista em ~{goal.projected_months_to_goal} meses
            </p>
          )}
        </div>

        {/* Actions */}
        {!isCompleted && (
          <div className="flex gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
            <button
              className="brut-btn-primary text-xs py-1.5 flex-1"
              onClick={() => setDepositOpen(true)}
            >
              + Aportar
            </button>
            <button
              className="brut-btn-secondary text-xs py-1.5 flex-1"
              onClick={() => setWithdrawOpen(true)}
            >
              ↩ Resgatar
            </button>
          </div>
        )}
      </div>

      {/* Deposit Modal */}
      {depositOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
          onClick={() => setDepositOpen(false)}
        >
          <div
            className="brut-card w-full max-w-sm p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display font-bold uppercase">Aportar — {goal.name}</h2>
            <div className="space-y-3">
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Valor (R$)
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="brut-input"
                  placeholder="0,00"
                  autoFocus
                />
              </div>
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Nota (opcional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="brut-input"
                  placeholder="Ex: salário de junho"
                />
              </div>
            </div>
            <div className="flex gap-3">
              <button className="brut-btn-secondary flex-1" onClick={() => setDepositOpen(false)}>
                Cancelar
              </button>
              <button
                className="brut-btn-primary flex-1"
                disabled={!amount || parseFloat(amount) <= 0 || depositMut.isPending}
                onClick={tryDeposit}
              >
                {depositMut.isPending ? "..." : "Confirmar"}
              </button>
            </div>
            {depositMut.isError && (
              <p className="font-mono text-xs text-accent-red">Erro ao registrar aporte.</p>
            )}
          </div>
        </div>
      )}

      {/* Withdraw Modal */}
      {withdrawOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
          onClick={() => setWithdrawOpen(false)}
        >
          <div
            className="brut-card w-full max-w-sm p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display font-bold uppercase">Resgatar — {goal.name}</h2>
            <p className="font-mono text-sm text-text-muted">
              Saldo disponível: <span className="text-text-primary">{fmtBRL(goal.current_amount)}</span>
            </p>
            <div className="space-y-3">
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Valor (R$)
                </label>
                <input
                  type="number"
                  min="0.01"
                  max={goal.current_amount}
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="brut-input"
                  placeholder="0,00"
                />
              </div>
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Nota (opcional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="brut-input"
                />
              </div>
              <div>
                <p className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Vira receita usável de {monthName}?
                </p>
                <div className="flex gap-4">
                  <label className="font-mono text-sm flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name={`to-usable-${goal.id}`}
                      checked={toUsable}
                      onChange={() => setToUsable(true)}
                    />
                    Sim
                  </label>
                  <label className="font-mono text-sm flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name={`to-usable-${goal.id}`}
                      checked={!toUsable}
                      onChange={() => setToUsable(false)}
                    />
                    Não
                  </label>
                </div>
              </div>
            </div>
            {amount && parseFloat(amount) > goal.current_amount && (
              <p className="font-mono text-xs text-accent-red">
                Valor excede o saldo disponível.
              </p>
            )}
            <div className="flex gap-3">
              <button className="brut-btn-secondary flex-1" onClick={() => setWithdrawOpen(false)}>
                Cancelar
              </button>
              <button
                className="brut-btn-destructive flex-1"
                disabled={
                  !amount ||
                  parseFloat(amount) <= 0 ||
                  parseFloat(amount) > goal.current_amount ||
                  withdrawMut.isPending
                }
                onClick={() => withdrawMut.mutate()}
              >
                {withdrawMut.isPending ? "..." : "Resgatar"}
              </button>
            </div>
          </div>
        </div>
      )}
      <CarryoverConfirmModal
        open={carryOpen}
        monthLabel={monthLabel}
        prevLabel={prevLabel}
        sobraAnterior={sobraAnterior}
        onUseCarryover={() => {
          setCarryOpen(false);
          depositMut.mutate();
        }}
        onNewIncome={() => {
          setCarryOpen(false);
          navigate({ to: "/income" });
        }}
        onSaveAnyway={() => {
          setCarryOpen(false);
          depositMut.mutate();
        }}
        onClose={() => setCarryOpen(false)}
      />
    </>
  );
}
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { PageShell } from "@/components/Header";
import { SavingsGoalCard } from "@/components/savings/SavingsGoalCard";
import { GoalHistoryModal } from "@/components/savings/GoalHistoryModal";
import { TabSwitcher } from "@/components/ui/TabSwitcher";
import type { SavingsGoal } from "@/types";
import { Sidebar } from "@/components/Sidebar";

export const Route = createFileRoute("/_authenticated/savings")({
  ssr: false,
  component: SavingsPage,
});

type GoalStatus = "active" | "completed" | "cancelled";

function NewGoalModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    name: "",
    icon: "🐷",
    target_amount: "",
    target_date: "",
    auto_contribution: false,
    auto_amount: "",
    auto_frequency: "monthly" as "monthly" | "weekly" | "biweekly",
    description: "",
  });

  const mut = useMutation({
    mutationFn: () =>
      api.post("/savings", {
        name: form.name,
        icon: form.icon,
        description: form.description || undefined,
        target_amount: parseFloat(form.target_amount),
        target_date: form.target_date || undefined,
        auto_contribution: form.auto_contribution,
        auto_amount: form.auto_contribution ? parseFloat(form.auto_amount) : undefined,
        auto_frequency: form.auto_contribution ? form.auto_frequency : undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["savings-goals"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      onClose();
    },
  });

  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 py-8"
      onClick={onClose}
    >
      <div
        className="brut-card w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display font-bold uppercase">Nova Meta</h2>
          <button onClick={onClose} className="font-mono text-text-muted hover:text-text-primary">
            ✕
          </button>
        </div>

        <div className="grid grid-cols-4 gap-3">
          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
              Ícone
            </label>
            <input
              type="text"
              value={form.icon}
              onChange={(e) => set("icon", e.target.value)}
              className="brut-input text-center text-xl"
              maxLength={2}
            />
          </div>
          <div className="col-span-3">
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
              Nome *
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              className="brut-input"
              placeholder="Ex: Viagem Europa"
              required
            />
          </div>
        </div>

        <div>
          <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
            Descrição
          </label>
          <input
            type="text"
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            className="brut-input"
            placeholder="Opcional"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
              Valor Objetivo (R$) *
            </label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={form.target_amount}
              onChange={(e) => set("target_amount", e.target.value)}
              className="brut-input"
              placeholder="0,00"
            />
          </div>
          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
              Data Alvo
            </label>
            <input
              type="date"
              value={form.target_date}
              onChange={(e) => set("target_date", e.target.value)}
              className="brut-input"
            />
          </div>
        </div>

        {/* Auto contribution toggle */}
        <div className="border-2 border-border-brut p-3">
          <div className="flex items-center justify-between">
            <p className="font-display font-bold uppercase text-xs">Aporte Automático</p>
            <div
              className={`flex cursor-pointer border-2 border-border-brut overflow-hidden`}
              onClick={() => set("auto_contribution", !form.auto_contribution)}
            >
              <div
                className={`px-3 py-1.5 font-display font-bold uppercase text-xs ${form.auto_contribution
                  ? "bg-bg-card text-text-muted"
                  : "bg-accent-yellow text-bg-base"
                  }`}
              >
                Não
              </div>
              <div
                className={`px-3 py-1.5 font-display font-bold uppercase text-xs border-l-2 border-border-brut ${form.auto_contribution
                  ? "bg-accent-yellow text-bg-base"
                  : "bg-bg-card text-text-muted"
                  }`}
              >
                Sim
              </div>
            </div>
          </div>
          {form.auto_contribution && (
            <div className="grid grid-cols-2 gap-3 mt-3">
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Valor (R$)
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.auto_amount}
                  onChange={(e) => set("auto_amount", e.target.value)}
                  className="brut-input"
                />
              </div>
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Frequência
                </label>
                <select
                  value={form.auto_frequency}
                  onChange={(e) => set("auto_frequency", e.target.value)}
                  className="brut-input"
                >
                  <option value="weekly">Semanal</option>
                  <option value="biweekly">Quinzenal</option>
                  <option value="monthly">Mensal</option>
                </select>
              </div>
            </div>
          )}
        </div>

        <div className="flex gap-3 pt-2">
          <button className="brut-btn-secondary flex-1" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="brut-btn-primary flex-1"
            disabled={!form.name || !form.target_amount || mut.isPending}
            onClick={() => mut.mutate()}
          >
            {mut.isPending ? "Criando..." : "Criar Meta"}
          </button>
        </div>
        {mut.isError && (
          <p className="font-mono text-xs text-accent-red">Erro ao criar meta. Tente novamente.</p>
        )}
      </div>
    </div>
  );
}

function SavingsPage() {
  const [filter, setFilter] = useState<GoalStatus>("active");
  const [newGoalOpen, setNewGoalOpen] = useState(false);
  const [historyGoal, setHistoryGoal] = useState<SavingsGoal | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const goalsQ = useQuery({
    queryKey: ["savings-goals", filter],
    queryFn: async () =>
      (await api.get<SavingsGoal[]>("/savings", { params: { status: filter } })).data,
  });

  const goals = goalsQ.data ?? [];

  const tabs = [
    { key: "active", label: "Ativas" },
    { key: "completed", label: "Concluídas" },
    { key: "cancelled", label: "Canceladas" },
  ];

  return (
    <>
      <div className="border-b-2 border-border-brut px-4 py-4 flex items-center justify-between sticky top-0 bg-bg-base z-30">
        <h1 className="font-display font-bold text-xl uppercase tracking-tight">🐷 Porquinhos</h1>
        <div className="flex items-center gap-2">
          <button
            className="brut-btn-secondary text-xs"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir menu"
          >
            ☰ Menu
          </button>
          <button className="brut-btn-primary text-sm py-2" onClick={() => setNewGoalOpen(true)}>
            + Nova Meta
          </button>
        </div>
      </div >

      <PageShell>
        <TabSwitcher
          tabs={tabs}
          active={filter}
          onChange={(k) => setFilter(k as GoalStatus)}
        />

        {goalsQ.isLoading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="brut-card p-4 h-52 animate-pulse bg-bg-card" />
            ))}
          </div>
        ) : goals.length === 0 ? (
          <div className="brut-card p-12 text-center mt-4">
            <p className="text-4xl mb-4">🐷</p>
            {filter === "active" ? (
              <>
                <p className="font-display font-bold uppercase text-lg">Nenhuma meta ainda</p>
                <p className="font-mono text-sm text-text-muted mt-2 mb-6">
                  Crie sua primeira meta de poupança
                </p>
                <button className="brut-btn-primary" onClick={() => setNewGoalOpen(true)}>
                  + Nova Meta
                </button>
              </>
            ) : filter === "completed" ? (
              <>
                <p className="font-display font-bold uppercase text-lg">Nenhuma meta concluída</p>
                <p className="font-mono text-sm text-text-muted mt-2">
                  Metas atingidas aparecerão aqui
                </p>
              </>
            ) : (
              <>
                <p className="font-display font-bold uppercase text-lg">Nenhuma meta cancelada</p>
                <p className="font-mono text-sm text-text-muted mt-2">
                  Metas canceladas aparecerão aqui
                </p>
              </>
            )}
          </div>

        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-4">
            {goals.map((goal) => (
              <SavingsGoalCard
                key={goal.id}
                goal={goal}
                onOpenHistory={setHistoryGoal}
              />
            ))}
          </div>
        )}
      </PageShell>

      {newGoalOpen && <NewGoalModal onClose={() => setNewGoalOpen(false)} />}
      {
        historyGoal && (
          <GoalHistoryModal goal={historyGoal} onClose={() => setHistoryGoal(null)} />
        )
      }
      {
        menuOpen && (
          <div className="fixed inset-0 z-50">
            <div
              className="absolute inset-0 bg-black/60"
              onClick={() => setMenuOpen(false)}
              aria-hidden
            />
            <Sidebar />
          </div>
        )
      }
    </>
  );
}
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { api } from "@/lib/api";
import type { Category, DashboardOverview, PaymentMethod, TransactionType } from "@/types";
import {
  CarryoverConfirmModal,
  needsCarryoverConfirm,
} from "@/components/ui/CarryoverConfirmModal";

interface Props {
  open: boolean;
  onClose: () => void;
}

const TYPES: { value: TransactionType; label: string }[] = [
  { value: "single", label: "Gasto Único" },
  { value: "subscription", label: "Assinatura" },
  { value: "installment", label: "Parcelamento" },
];

export function NewTransactionModal({ open, onClose }: Props) {
  const qc = useQueryClient();
  const [type, setType] = useState<TransactionType>("single");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [categoryId, setCategoryId] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [installments, setInstallments] = useState("2");
  const [error, setError] = useState<string | null>(null);
  const [carryOpen, setCarryOpen] = useState(false);
  const navigate = useNavigate();

  const { data: categories } = useQuery({
    queryKey: ["categories"],
    queryFn: async () => (await api.get<Category[]>("/categories")).data,
    enabled: open,
  });
  const { data: paymentMethods } = useQuery({
    queryKey: ["payment-methods"],
    queryFn: async () => (await api.get<PaymentMethod[]>("/payment-methods")).data,
    enabled: open,
  });

  // Overview do mês do lançamento (receitas_usaveis/sobra_anterior p/ carryover).
  const ym = date.slice(0, 7);
  const { data: overview } = useQuery({
    queryKey: ["dashboard-summary", ym],
    queryFn: async () =>
      (await api.get<DashboardOverview>("/dashboard/summary", { params: { month: ym } })).data,
    enabled: open,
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

  const trySubmit = () => {
    setError(null);
    if (needsCarryoverConfirm(usaveisMes, Number(amount))) {
      setCarryOpen(true);
      return;
    }
    mutation.mutate();
  };

  useEffect(() => {
    if (!open) {
      setType("single");
      setDescription("");
      setAmount("");
      setDate(new Date().toISOString().slice(0, 10));
      setCategoryId("");
      setPaymentMethodId("");
      setInstallments("2");
      setError(null);
    }
  }, [open]);

  const mutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        description,
        amount: Number(amount),
        date,
        type,
        category_id: categoryId,
        payment_method_id: paymentMethodId,
      };
      if (type === "installment") payload.installments_count = Number(installments);
      return (await api.post("/transactions", payload)).data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      qc.invalidateQueries({ queryKey: ["installments"] });
      qc.invalidateQueries({ queryKey: ["subscriptions"] });
      onClose();
    },
    onError: (err: any) => setError(err?.response?.data?.message ?? "Falha ao salvar"),
  });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 md:p-8">
      <div
        className="w-full max-w-xl border-[3px] border-border-brut bg-bg-card p-6"
        style={{ boxShadow: "6px 6px 0 var(--accent-yellow)" }}
      >
        <div className="flex items-start justify-between">
          <h2 className="font-display text-2xl font-bold uppercase">Nova Transação</h2>
          <button onClick={onClose} className="brut-btn-destructive !px-2 !py-1 text-xs">X</button>
        </div>

        <div className="mt-6 grid grid-cols-3 gap-0 border-2 border-border-brut">
          {TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => setType(t.value)}
              className={`px-3 py-3 font-display text-xs font-bold uppercase tracking-wider transition-colors ${
                type === t.value ? "bg-accent-yellow text-bg-base" : "bg-bg-card text-text-primary hover:bg-bg-base"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            trySubmit();
          }}
          className="mt-6 space-y-4"
        >
          <Field label="Descrição">
            <input required value={description} onChange={(e) => setDescription(e.target.value)} className="brut-input" />
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Valor total (R$)">
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="brut-input"
              />
            </Field>
            <Field label="Data">
              <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className="brut-input" />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Categoria">
              <select required value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="brut-input">
                <option value="">Selecionar...</option>
                {categories?.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Forma de pagamento">
              <select required value={paymentMethodId} onChange={(e) => setPaymentMethodId(e.target.value)} className="brut-input">
                <option value="">Selecionar...</option>
                {paymentMethods?.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </Field>
          </div>

          {type === "installment" && (
            <Field label="Número de parcelas">
              <input
                required
                type="number"
                min="2"
                max="60"
                value={installments}
                onChange={(e) => setInstallments(e.target.value)}
                className="brut-input"
              />
            </Field>
          )}

          {error && (
            <div className="border-2 border-accent-red bg-bg-base p-3 text-sm text-accent-red">{error}</div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="brut-btn-secondary text-sm">Cancelar</button>
            <button type="submit" disabled={mutation.isPending} className="brut-btn-primary text-sm disabled:opacity-60">
              {mutation.isPending ? "Salvando..." : "Confirmar"}
            </button>
          </div>
        </form>
      </div>
      <CarryoverConfirmModal
        open={carryOpen}
        monthLabel={monthLabel}
        prevLabel={prevLabel}
        sobraAnterior={sobraAnterior}
        onUseCarryover={() => {
          setCarryOpen(false);
          mutation.mutate();
        }}
        onNewIncome={() => {
          setCarryOpen(false);
          onClose();
          navigate({ to: "/income" });
        }}
        onSaveAnyway={() => {
          setCarryOpen(false);
          mutation.mutate();
        }}
        onClose={() => setCarryOpen(false)}
      />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block font-display text-xs font-bold uppercase tracking-wider text-text-muted">{label}</span>
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

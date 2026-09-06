import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { fmtBRL, fmtDate } from "@/lib/format";
import { TabSwitcher } from "@/components/ui/TabSwitcher";
import { ProgressBar } from "@/components/ui/ProgressBar";
import {
  CarryoverConfirmModal,
  needsCarryoverConfirm,
} from "@/components/ui/CarryoverConfirmModal";
import { Header, PageShell } from "@/components/Header";

import type { PhysicalDebtor, LegalDebt, LegalDebtType, DashboardOverview } from "@/types";
import { Sidebar } from "@/components/Sidebar";

export const Route = createFileRoute("/_authenticated/debts")({
  ssr: false,
  component: DebtsPage,
});

// ── Physical Debtor Card ───────────────────────────────────────────────────────

function PhysicalDebtorCard({ debtor }: { debtor: PhysicalDebtor }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [carryOpen, setCarryOpen] = useState(false);

  const daysUntilDue = debtor.due_date
    ? Math.ceil((new Date(debtor.due_date).getTime() - Date.now()) / 86400000)
    : null;
  const nearDue = daysUntilDue !== null && daysUntilDue <= 7 && daysUntilDue >= 0;
  const overdue = daysUntilDue !== null && daysUntilDue < 0;

  const payMut = useMutation({
    mutationFn: () =>
      api.post(`/physical-debts/${debtor.id}/pay`, {
        amount: parseFloat(amount),
        payment_date: payDate,
        note: note || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["physical-debts"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setPayOpen(false);
      setAmount("");
      setNote("");
    },
  });

  const previewBalance = amount
    ? Math.max(0, debtor.current_balance - parseFloat(amount))
    : null;

  // Overview do mês do pagamento (receitas_usaveis/sobra_anterior p/ carryover).
  const physYm = payDate.slice(0, 7);
  const { data: physOverview } = useQuery({
    queryKey: ["dashboard-summary", physYm],
    queryFn: async () =>
      (await api.get<DashboardOverview>("/dashboard/summary", { params: { month: physYm } })).data,
    enabled: payOpen,
    staleTime: 60_000,
  });
  const physUsaveis = physOverview?.receitas_usaveis ?? 0;
  const physSobraAnterior = physOverview?.sobra_anterior ?? 0;
  const [physY, physM] = physYm.split("-").map(Number);
  const physMonthLabel = new Date(physY, physM - 1, 1)
    .toLocaleString("pt-BR", { month: "long", year: "numeric" })
    .replace(" de ", "/");
  const physPrevLabel = new Date(physY, physM - 2, 1)
    .toLocaleString("pt-BR", { month: "long", year: "numeric" })
    .replace(" de ", "/");

  const tryPhysPay = () => {
    if (needsCarryoverConfirm(physUsaveis, Number(amount))) {
      setCarryOpen(true);
      return;
    }
    payMut.mutate();
  };

  return (
    <>
      <div className="brut-card p-4 space-y-3" style={{ boxShadow: "4px 4px 0 #FF3B3B" }}>
        <div className="flex items-start justify-between">
          <h3 className="font-display font-bold uppercase text-sm">{debtor.name}</h3>
          <span
            className={`font-display font-bold uppercase text-[10px] px-1.5 py-0.5 border ${debtor.status === "paid"
              ? "border-[#10B981] text-[#10B981]"
              : "border-accent-red text-accent-red"
              }`}
          >
            {debtor.status === "paid" ? "Pago" : debtor.status === "renegotiated" ? "Reneg." : "Ativo"}
          </span>
        </div>

        <div className="border-t border-border-brut" />

        <div className="space-y-0.5 font-mono text-sm">
          <div className="flex justify-between text-text-muted">
            <span>Original:</span>
            <span>{fmtBRL(debtor.original_amount)}</span>
          </div>
          <div className="flex justify-between text-text-muted">
            <span>Pago:</span>
            <span>{fmtBRL(debtor.original_amount - debtor.current_balance)}</span>
          </div>
          <div className="flex justify-between font-bold text-accent-red text-base mt-1">
            <span>DEVE:</span>
            <span>{fmtBRL(debtor.current_balance)}</span>
          </div>
        </div>

        {debtor.due_date && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-text-muted">Vence: {fmtDate(debtor.due_date)}</span>
            {(nearDue || overdue) && (
              <span className="font-display font-bold uppercase text-[10px] bg-accent-red text-white px-1.5 py-0.5">
                {overdue ? "Atrasado" : `${daysUntilDue}d`}
              </span>
            )}
          </div>
        )}

        {debtor.status === "active" && (
          <button
            className="brut-btn-primary w-full text-xs py-2"
            onClick={() => setPayOpen(true)}
          >
            Registrar Pagamento
          </button>
        )}
      </div>

      {payOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
          onClick={() => setPayOpen(false)}
        >
          <div
            className="brut-card w-full max-w-sm p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display font-bold uppercase">
              Pagamento — {debtor.name}
            </h2>
            <p className="font-mono text-sm text-text-muted">
              Saldo devedor: <span className="text-accent-red">{fmtBRL(debtor.current_balance)}</span>
            </p>
            <div className="space-y-3">
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Valor (R$)
                </label>
                <input
                  type="number"
                  min="0.01"
                  max={debtor.current_balance}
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
                  Data
                </label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="brut-input"
                />
              </div>
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Nota
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="brut-input"
                />
              </div>
            </div>
            {previewBalance !== null && (
              <p className="font-mono text-xs text-text-muted border border-border-brut p-2">
                Após este pagamento: saldo restante ={" "}
                <span className={previewBalance === 0 ? "text-[#10B981]" : "text-accent-red"}>
                  {fmtBRL(previewBalance)}
                </span>
              </p>
            )}
            {amount && parseFloat(amount) > debtor.current_balance && (
              <p className="font-mono text-xs text-accent-red">Valor excede o saldo devedor.</p>
            )}
            <div className="flex gap-3">
              <button className="brut-btn-secondary flex-1" onClick={() => setPayOpen(false)}>
                Cancelar
              </button>
              <button
                className="brut-btn-primary flex-1"
                disabled={
                  !amount ||
                  parseFloat(amount) <= 0 ||
                  parseFloat(amount) > debtor.current_balance ||
                  payMut.isPending
                }
                onClick={tryPhysPay}
              >
                {payMut.isPending ? "..." : "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}
      <CarryoverConfirmModal
        open={carryOpen}
        monthLabel={physMonthLabel}
        prevLabel={physPrevLabel}
        sobraAnterior={physSobraAnterior}
        onUseCarryover={() => {
          setCarryOpen(false);
          payMut.mutate();
        }}
        onNewIncome={() => {
          setCarryOpen(false);
          navigate({ to: "/income" });
        }}
        onSaveAnyway={() => {
          setCarryOpen(false);
          payMut.mutate();
        }}
        onClose={() => setCarryOpen(false)}
      />
    </>
  );
}

// ── Legal Debt Card ────────────────────────────────────────────────────────────

function LegalDebtCard({ debt }: { debt: LegalDebt }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [payOpen, setPayOpen] = useState(false);
  const [amountPaid, setAmountPaid] = useState(String(debt.installment_amount));
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [carryOpen, setCarryOpen] = useState(false);

  const daysUntilDue = Math.ceil(
    (new Date(debt.next_due_date).getTime() - Date.now()) / 86400000,
  );
  const nearDue = daysUntilDue <= 7 && daysUntilDue >= 0;
  const overdue = daysUntilDue < 0;

  const paidPct = debt.paid_pct ?? (debt.current_installment - 1) / debt.total_installments * 100;

  const payMut = useMutation({
    mutationFn: () =>
      api.post(`/legal-debts/${debt.id}/pay`, {
        installment_number: debt.current_installment,
        amount_paid: parseFloat(amountPaid),
        payment_date: payDate,
        note: note || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["legal-debts"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setPayOpen(false);
    },
  });

  // Overview do mês do pagamento (receitas_usaveis/sobra_anterior p/ carryover).
  const legalYm = payDate.slice(0, 7);
  const { data: legalOverview } = useQuery({
    queryKey: ["dashboard-summary", legalYm],
    queryFn: async () =>
      (await api.get<DashboardOverview>("/dashboard/summary", { params: { month: legalYm } })).data,
    enabled: payOpen,
    staleTime: 60_000,
  });
  const legalUsaveis = legalOverview?.receitas_usaveis ?? 0;
  const legalSobraAnterior = legalOverview?.sobra_anterior ?? 0;
  const [legalY, legalM] = legalYm.split("-").map(Number);
  const legalMonthLabel = new Date(legalY, legalM - 1, 1)
    .toLocaleString("pt-BR", { month: "long", year: "numeric" })
    .replace(" de ", "/");
  const legalPrevLabel = new Date(legalY, legalM - 2, 1)
    .toLocaleString("pt-BR", { month: "long", year: "numeric" })
    .replace(" de ", "/");

  const tryLegalPay = () => {
    if (needsCarryoverConfirm(legalUsaveis, Number(amountPaid))) {
      setCarryOpen(true);
      return;
    }
    payMut.mutate();
  };

  return (
    <>
      <div className="brut-card p-4 space-y-3" style={{ boxShadow: "4px 4px 0 #FF3B3B" }}>
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display font-bold uppercase text-sm">{debt.institution_name}</h3>
            <p className="font-mono text-xs text-text-muted capitalize">{debt.debt_type.replace("_", " ")}</p>
          </div>
          <span
            className={`font-display font-bold uppercase text-[10px] px-1.5 py-0.5 border ${debt.status === "paid"
              ? "border-[#10B981] text-[#10B981]"
              : "border-accent-red text-accent-red"
              }`}
          >
            {debt.status}
          </span>
        </div>

        <div className="border-t border-border-brut" />

        <div>
          <p className="font-mono text-xs text-text-muted mb-1.5">
            Parcela {debt.current_installment} de {debt.total_installments}
          </p>
          <ProgressBar value={paidPct} />
          <p className="font-mono text-xs text-text-muted text-right mt-0.5">
            {paidPct.toFixed(0)}% pago
          </p>
        </div>

        <div className="space-y-0.5 font-mono text-sm">
          <div className="flex justify-between text-text-muted">
            <span>Parcela:</span>
            <span>{fmtBRL(debt.installment_amount)}/mês</span>
          </div>
          <div className="flex justify-between font-bold text-accent-red">
            <span>Saldo:</span>
            <span>{fmtBRL(debt.outstanding_balance)}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-text-muted">
            Próx. vcto: {fmtDate(debt.next_due_date)}
          </span>
          {(nearDue || overdue) && (
            <span className="font-display font-bold uppercase text-[10px] bg-accent-red text-white px-1.5 py-0.5">
              {overdue ? "Vencido" : `${daysUntilDue}d`}
            </span>
          )}
        </div>

        {debt.status === "active" && (
          <div className="flex gap-2">
            <button
              className="brut-btn-primary flex-1 text-xs py-2"
              onClick={() => setPayOpen(true)}
            >
              Pagar Parcela
            </button>
            <Link
              to="/legal-debts/$id"
              params={{ id: debt.id }}
              className="brut-btn-secondary text-xs py-2 px-3"
            >
              Ver +
            </Link>
          </div>
        )}
      </div>

      {payOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
          onClick={() => setPayOpen(false)}
        >
          <div
            className="brut-card w-full max-w-sm p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display font-bold uppercase">
              Pagar Parcela — {debt.institution_name}
            </h2>
            <p className="font-mono text-sm text-text-muted">
              Parcela {debt.current_installment}/{debt.total_installments} · vence{" "}
              {fmtDate(debt.next_due_date)}
            </p>
            <div className="space-y-3">
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Valor Pago (R$)
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.value)}
                  className="brut-input"
                />
                {parseFloat(amountPaid) < debt.installment_amount && (
                  <p className="font-mono text-xs text-accent-red mt-1">
                    ⚠ Valor abaixo da parcela ({fmtBRL(debt.installment_amount)})
                  </p>
                )}
              </div>
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Data de pagamento
                </label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="brut-input"
                />
              </div>
              <div>
                <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                  Nota
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="brut-input"
                />
              </div>
            </div>
            <div className="flex gap-3">
              <button className="brut-btn-secondary flex-1" onClick={() => setPayOpen(false)}>
                Cancelar
              </button>
              <button
                className="brut-btn-primary flex-1"
                disabled={!amountPaid || parseFloat(amountPaid) <= 0 || payMut.isPending}
                onClick={tryLegalPay}
              >
                {payMut.isPending ? "..." : "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}
      <CarryoverConfirmModal
        open={carryOpen}
        monthLabel={legalMonthLabel}
        prevLabel={legalPrevLabel}
        sobraAnterior={legalSobraAnterior}
        onUseCarryover={() => {
          setCarryOpen(false);
          payMut.mutate();
        }}
        onNewIncome={() => {
          setCarryOpen(false);
          navigate({ to: "/income" });
        }}
        onSaveAnyway={() => {
          setCarryOpen(false);
          payMut.mutate();
        }}
        onClose={() => setCarryOpen(false)}
      />
    </>
  );
}

// ── New Physical Debt Modal ────────────────────────────────────────────────────

function NewPhysicalModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    name: "",
    contact: "",
    original_amount: "",
    due_date: "",
    notes: "",
  });

  const mut = useMutation({
    mutationFn: () =>
      api.post("/physical-debts", {
        name: form.name,
        contact: form.contact || undefined,
        original_amount: parseFloat(form.original_amount),
        due_date: form.due_date || undefined,
        notes: form.notes || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["physical-debts"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      onClose();
    },
  });

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
      onClick={onClose}
    >
      <div
        className="brut-card w-full max-w-sm p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-display font-bold uppercase">Nova Dívida com Pessoa</h2>
        <div className="space-y-3">
          {[
            { k: "name", label: "Nome *", placeholder: "Ex: João Silva", type: "text" },
            { k: "contact", label: "Contato", placeholder: "Telefone ou e-mail", type: "text" },
            { k: "original_amount", label: "Valor (R$) *", placeholder: "0,00", type: "number" },
            { k: "due_date", label: "Data de vencimento", placeholder: "", type: "date" },
          ].map(({ k, label, placeholder, type }) => (
            <div key={k}>
              <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                {label}
              </label>
              <input
                type={type}
                value={form[k as keyof typeof form]}
                onChange={(e) => set(k, e.target.value)}
                className="brut-input"
                placeholder={placeholder}
              />
            </div>
          ))}
          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
              Notas
            </label>
            <textarea
              value={form.notes}
              onChange={(e) => set("notes", e.target.value)}
              className="brut-input resize-none h-20"
            />
          </div>
        </div>
        <div className="flex gap-3">
          <button className="brut-btn-secondary flex-1" onClick={onClose}>Cancelar</button>
          <button
            className="brut-btn-primary flex-1"
            disabled={!form.name || !form.original_amount || mut.isPending}
            onClick={() => mut.mutate()}
          >
            {mut.isPending ? "..." : "Criar"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── New Legal Debt Modal ───────────────────────────────────────────────────────

const LEGAL_TYPES: { value: LegalDebtType; label: string }[] = [
  { value: "loan", label: "Empréstimo" },
  { value: "financing", label: "Financiamento" },
  { value: "credit_card", label: "Cartão de Crédito" },
  { value: "overdraft", label: "Cheque Especial" },
  { value: "other", label: "Outro" },
];

function NewLegalModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    institution_name: "",
    debt_type: "loan" as LegalDebtType,
    contracted_amount: "",
    total_installments: "",
    installment_amount: "",
    due_day: "",
    interest_rate: "",
    notes: "",
  });

  const mut = useMutation({
    mutationFn: () =>
      api.post("/legal-debts", {
        institution_name: form.institution_name,
        debt_type: form.debt_type,
        contracted_amount: parseFloat(form.contracted_amount),
        total_installments: parseInt(form.total_installments),
        installment_amount: parseFloat(form.installment_amount),
        due_day: parseInt(form.due_day),
        interest_rate: form.interest_rate ? parseFloat(form.interest_rate) : undefined,
        notes: form.notes || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["legal-debts"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      onClose();
    },
  });

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 py-8"
      onClick={onClose}
    >
      <div
        className="brut-card w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-display font-bold uppercase">Nova Dívida com Instituição</h2>
        <div className="space-y-3">
          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
              Instituição *
            </label>
            <input
              type="text"
              value={form.institution_name}
              onChange={(e) => set("institution_name", e.target.value)}
              className="brut-input"
              placeholder="Ex: Banco Itaú"
            />
          </div>
          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
              Tipo *
            </label>
            <select
              value={form.debt_type}
              onChange={(e) => set("debt_type", e.target.value)}
              className="brut-input"
            >
              {LEGAL_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                Valor Contratado *
              </label>
              <input type="number" min="0" step="0.01" value={form.contracted_amount} onChange={(e) => set("contracted_amount", e.target.value)} className="brut-input" placeholder="0,00" />
            </div>
            <div>
              <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                Nº Parcelas *
              </label>
              <input type="number" min="1" value={form.total_installments} onChange={(e) => set("total_installments", e.target.value)} className="brut-input" placeholder="36" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                Valor da Parcela *
              </label>
              <input type="number" min="0" step="0.01" value={form.installment_amount} onChange={(e) => set("installment_amount", e.target.value)} className="brut-input" placeholder="850,00" />
            </div>
            <div>
              <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
                Dia vencimento *
              </label>
              <input type="number" min="1" max="28" value={form.due_day} onChange={(e) => set("due_day", e.target.value)} className="brut-input" placeholder="5" />
            </div>
          </div>
          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">
              Taxa de Juros (% a.m.)
            </label>
            <input type="number" min="0" step="0.01" value={form.interest_rate} onChange={(e) => set("interest_rate", e.target.value)} className="brut-input" placeholder="1,5" />
          </div>
          <div>
            <label className="font-display font-bold uppercase text-xs text-text-muted block mb-1">Notas</label>
            <textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} className="brut-input resize-none h-16" />
          </div>
        </div>
        <div className="flex gap-3">
          <button className="brut-btn-secondary flex-1" onClick={onClose}>Cancelar</button>
          <button
            className="brut-btn-primary flex-1"
            disabled={!form.institution_name || !form.contracted_amount || !form.total_installments || !form.installment_amount || !form.due_day || mut.isPending}
            onClick={() => mut.mutate()}
          >
            {mut.isPending ? "..." : "Criar"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────

function DebtsPage() {
  const [tab, setTab] = useState<"physical" | "legal">("physical");
  const [physFilter, setPhysFilter] = useState<"active" | "paid" | "renegotiated">("active");
  const [legalFilter, setLegalFilter] = useState<"active" | "paid" | "defaulted">("active");
  const [newPhysOpen, setNewPhysOpen] = useState(false);
  const [newLegalOpen, setNewLegalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const physQ = useQuery({
    queryKey: ["physical-debts", physFilter],
    queryFn: async () =>
      (await api.get<PhysicalDebtor[]>("/physical-debts", { params: { status: physFilter } })).data,
  });
  const legalQ = useQuery({
    queryKey: ["legal-debts", legalFilter],
    queryFn: async () =>
      (await api.get<LegalDebt[]>("/legal-debts", { params: { status: legalFilter } })).data,
  });

  const alertsQ = useQuery({
    queryKey: ["debt-alerts"],
    queryFn: async () => {
      const [phys, legal] = await Promise.all([
        api.get<PhysicalDebtor[]>("/physical-debts/alerts/upcoming"),
        api.get<LegalDebt[]>("/legal-debts/alerts/upcoming"),
      ]);
      return { physical: phys.data.length, legal: legal.data.length };
    },
    staleTime: 60_000,
  });

  const tabs = [
    {
      key: "physical",
      label: "Pessoas Físicas",
      badge: alertsQ.data?.physical,
    },
    {
      key: "legal",
      label: "Instituições",
      badge: alertsQ.data?.legal,
    },
  ];

  const physSubTabs = [
    { key: "active", label: "Ativas" },
    { key: "paid", label: "Pagas" },
    { key: "renegotiated", label: "Reneg." },
  ];
  const legalSubTabs = [
    { key: "active", label: "Ativas" },
    { key: "paid", label: "Pagas" },
    { key: "defaulted", label: "Inadimp." },
  ];

  return (
    <>
      <Header />
      <PageShell>
        <div className="flex justify-center items-center gap-2">
          <h1 className="font-display font-bold text-xl uppercase tracking-tight">💳 Dívidas</h1>
          <div className="flex items-center gap-2">
            {tab === "physical" ? (
              <button className="brut-btn-primary text-sm py-2" onClick={() => setNewPhysOpen(true)}>
                + Nova Dívida
              </button>
            ) : (
              <button className="brut-btn-primary text-sm py-2" onClick={() => setNewLegalOpen(true)}>
                + Nova Dívida
              </button>
            )}
          </div>
        </div>
        <TabSwitcher tabs={tabs} active={tab} onChange={(k) => setTab(k as any)} />
        {tab === "physical" && (
          <>
            <div className="mt-4">
              <TabSwitcher
                tabs={physSubTabs}
                active={physFilter}
                onChange={(k) => setPhysFilter(k as any)}
              />
            </div>
            {physQ.isLoading ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-4">
                {[1, 2, 3].map((i) => <div key={i} className="brut-card p-4 h-48 animate-pulse" />)}
              </div>
            ) : (physQ.data ?? []).length === 0 ? (
              <div className="brut-card p-10 text-center mt-4">
                {physFilter === "active" ? (
                  <>
                    <p className="font-display font-bold uppercase">Nenhuma dívida ativa</p>
                    <p className="font-mono text-sm text-text-muted mt-2 mb-4">
                      Registre uma dívida com pessoa física
                    </p>
                    <button className="brut-btn-primary" onClick={() => setNewPhysOpen(true)}>
                      + Registrar Dívida
                    </button>
                  </>
                ) : physFilter === "paid" ? (
                  <>
                    <p className="font-display font-bold uppercase">Nenhuma dívida paga</p>
                    <p className="font-mono text-sm text-text-muted mt-2">
                      Dívidas quitadas aparecerão aqui
                    </p>
                  </>
                ) : physFilter === "renegotiated" ? (
                  <>
                    <p className="font-display font-bold uppercase">Nenhuma dívida renegociada</p>
                    <p className="font-mono text-sm text-text-muted mt-2">
                      Dívidas renegociadas aparecerão aqui
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-display font-bold uppercase">Nenhum devedor inadimplente</p>
                    <p className="font-mono text-sm text-text-muted mt-2">
                      Devedores em atraso aparecerão aqui
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-4">
                {(physQ.data ?? []).map((d) => (
                  <PhysicalDebtorCard key={d.id} debtor={d} />
                ))}
              </div>
            )}
          </>
        )}

        {tab === "legal" && (
          <>
            <div className="mt-4">
              <TabSwitcher
                tabs={legalSubTabs}
                active={legalFilter}
                onChange={(k) => setLegalFilter(k as any)}
              />
            </div>
            {legalQ.isLoading ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-4">
                {[1, 2, 3].map((i) => <div key={i} className="brut-card p-4 h-48 animate-pulse" />)}
              </div>
            ) : (legalQ.data ?? []).length === 0 ? (
              <div className="brut-card p-10 text-center mt-4">
                {legalFilter === "active" ? (
                  <>
                    <p className="font-display font-bold uppercase">Nenhuma dívida ativa</p>
                    <p className="font-mono text-sm text-text-muted mt-2 mb-4">
                      Registre um financiamento ou empréstimo
                    </p>
                    <button className="brut-btn-primary" onClick={() => setNewLegalOpen(true)}>
                      + Registrar Dívida
                    </button>
                  </>
                ) : legalFilter === "paid" ? (
                  <>
                    <p className="font-display font-bold uppercase">Nenhuma dívida paga</p>
                    <p className="font-mono text-sm text-text-muted mt-2">
                      Dívidas quitadas aparecerão aqui
                    </p>
                  </>
                ) : legalFilter === "renegotiated" ? (
                  <>
                    <p className="font-display font-bold uppercase">Nenhuma dívida renegociada</p>
                    <p className="font-mono text-sm text-text-muted mt-2">
                      Dívidas renegociadas aparecerão aqui
                    </p>
                  </>
                ) : legalFilter === "defaulted" ? (
                  <>
                    <p className="font-display font-bold uppercase">Nenhuma dívida inadimplente</p>
                    <p className="font-mono text-sm text-text-muted mt-2">
                      Dívidas em inadimplência aparecerão aqui
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-display font-bold uppercase">Nenhuma dívida cancelada</p>
                    <p className="font-mono text-sm text-text-muted mt-2">
                      Dívidas canceladas aparecerão aqui
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-4">
                {(legalQ.data ?? []).map((d) => (
                  <LegalDebtCard key={d.id} debt={d} />
                ))}
              </div>
            )}
          </>
        )}
      </PageShell>

      {newPhysOpen && <NewPhysicalModal onClose={() => setNewPhysOpen(false)} />}
      {newLegalOpen && <NewLegalModal onClose={() => setNewLegalOpen(false)} />}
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
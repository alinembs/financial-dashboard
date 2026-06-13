import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatBRL, formatDate } from "@/lib/format";
import type { InstallmentGroup, Transaction } from "@/types";

export function InstallmentsList({ items }: { items: InstallmentGroup[] }) {
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: async (id: string) => api.delete(`/transactions/installment-group/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["installments"] });
    },
  });

  if (!items.length) return <Empty label="// sem parcelamentos ativos" />;

  return (
    <ul className="divide-y-[1px] divide-border-brut/40">
      {items.map((g) => (
        <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <div className="font-display text-sm font-bold uppercase">{g.description}</div>
            <div className="mt-0.5 font-mono text-xs text-text-muted">
              Parcela {g.current_installment} de {g.total_installments} · próx. {formatDate(g.next_due_date)}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="money text-sm">{formatBRL(g.installment_amount)}</span>
            <button onClick={() => del.mutate(g.id)} className="brut-btn-destructive !px-2 !py-1 text-xs">
              Excluir
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SubscriptionsList({ items }: { items: Transaction[] }) {
  if (!items.length) return <Empty label="// sem assinaturas no mês" />;
  return (
    <ul className="divide-y-[1px] divide-border-brut/40">
      {items.map((t) => (
        <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <div className="font-display text-sm font-bold uppercase">{t.description}</div>
            <div className="mt-0.5 flex gap-2 font-mono text-xs text-text-muted">
              {t.category && (
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2 w-2 border border-border-brut" style={{ backgroundColor: t.category.color }} />
                  {t.category.name}
                </span>
              )}
              {t.payment_method && <span>· {t.payment_method.name}</span>}
            </div>
          </div>
          <span className="money text-sm">{formatBRL(t.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

export function TransactionsList({ items }: { items: Transaction[] }) {
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: async (id: string) => api.delete(`/transactions/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  if (!items.length) return <Empty label="// nenhuma transação no mês" />;
  return (
    <ul className="divide-y-[1px] divide-border-brut/40">
      {items.map((t) => (
        <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <div className="font-display text-sm font-bold uppercase">{t.description}</div>
            <div className="mt-0.5 flex flex-wrap gap-2 font-mono text-xs text-text-muted">
              <span>{formatDate(t.due_date ?? t.date)}</span>
              {t.category && (
                <span className="inline-flex items-center gap-1">
                  ·
                  <span className="inline-block h-2 w-2 border border-border-brut" style={{ backgroundColor: t.category.color }} />
                  {t.category.name}
                </span>
              )}
              {t.payment_method && <span>· {t.payment_method.name}</span>}
              {t.type === "installment" && t.installment_number && (
                <span>· {t.installment_number}/{t.installments}</span>
              )}
              {t.type === "subscription" && <span>· assinatura</span>}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="money text-sm">{formatBRL(t.amount)}</span>
            <button onClick={() => del.mutate(t.id)} className="brut-btn-destructive !px-2 !py-1 text-xs">
              Excluir
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Empty({ label }: { label: string }) {
  return <div className="py-6 text-center font-mono text-sm text-text-muted">{label}</div>;
}

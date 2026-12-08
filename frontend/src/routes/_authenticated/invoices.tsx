import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatBRL } from "@/lib/format";
import { todayLocal } from "@/domain/shared";
import { Header, PageShell } from "@/components/Header";
import type { InvoiceDetail, InvoiceSummary, PaymentMethod } from "@/types";

export const Route = createFileRoute("/_authenticated/invoices")({
  ssr: false,
  component: InvoicesPage,
});

const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

function formatRefMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return `${MONTH_NAMES[m - 1] ?? m}/${y}`;
}

function formatDateBr(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function InvoicesPage() {
  const qc = useQueryClient();
  const [cardFilter, setCardFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "paid">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: methods = [] } = useQuery({
    queryKey: ["payment-methods"],
    queryFn: async () => (await api.get<PaymentMethod[]>("/payment-methods")).data,
  });
  const cards = methods.filter((m) => m.type === "credit_card");
  const cardById = new Map(cards.map((c) => [c.id, c]));

  const { data: invoices = [], isLoading } = useQuery({
    queryKey: ["invoices", cardFilter, statusFilter],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (cardFilter) params.payment_method_id = cardFilter;
      if (statusFilter === "open") params.is_paid = "false";
      if (statusFilter === "paid") params.is_paid = "true";
      return (await api.get<InvoiceSummary[]>("/invoices", { params })).data;
    },
  });

  const payMutation = useMutation({
    mutationFn: async (id: string) => (await api.post(`/invoices/${id}/pay`)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["invoice-detail"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      qc.invalidateQueries({ queryKey: ["transactions"] });
    },
  });

  const reopenMutation = useMutation({
    mutationFn: async (id: string) => (await api.post(`/invoices/${id}/reopen`)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["invoice-detail"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
      qc.invalidateQueries({ queryKey: ["transactions"] });
    },
  });

  const today = todayLocal();
  const totalOpen = invoices.filter((i) => !i.is_paid).reduce((acc, i) => acc + i.total, 0);

  return (
    <>
      <Header />
      <PageShell>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold uppercase">Faturas de Cartão</h1>
            <p className="text-sm text-text-muted mt-0.5">
              Compras entram pelo dia de fechamento e contam no mês do vencimento.
            </p>
          </div>
          <Link to="/categories" className="brut-btn-secondary text-xs">
            Gerenciar cartões
          </Link>
        </div>

        {/* Filtros + Resumo */}
        <section className="brut-card p-4 flex flex-wrap items-center gap-3">
          <select
            value={cardFilter}
            onChange={(e) => setCardFilter(e.target.value)}
            className="brut-input text-xs"
          >
            <option value="">Todos os cartões ({cards.length})</option>
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (fecha {c.closing_day} · vence {c.due_day})
              </option>
            ))}
          </select>

          <div className="flex gap-1">
            {(
              [
                ["all", "Todas"],
                ["open", "Em aberto"],
                ["paid", "Pagas"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={
                  statusFilter === val
                    ? "brut-btn-primary !px-3 !py-1.5 text-xs"
                    : "brut-btn-secondary !px-3 !py-1.5 text-xs"
                }
              >
                {label}
              </button>
            ))}
          </div>

          <div className="ml-auto text-xs">
            <span className="text-text-muted">Em aberto: </span>
            <span className="money font-bold text-text-primary">{formatBRL(totalOpen)}</span>
          </div>
        </section>

        {cards.length === 0 ? (
          <section className="brut-card p-6 text-center space-y-3">
            <p className="font-mono text-sm text-text-muted">
              Nenhum cartão de crédito cadastrado ainda.
            </p>
            <Link to="/categories" className="brut-btn-primary inline-block text-xs">
              + Cadastrar cartão em Categorias
            </Link>
          </section>
        ) : isLoading ? (
          <div className="space-y-3">
            <div className="brut-skeleton h-20 w-full" />
            <div className="brut-skeleton h-20 w-full" />
          </div>
        ) : invoices.length === 0 ? (
          <section className="brut-card p-6 text-center">
            <p className="text-sm text-text-muted">
              Nenhuma fatura encontrada para este filtro.
            </p>
          </section>
        ) : (
          <div className="space-y-4">
            {invoices.map((inv) => {
              const card = cardById.get(inv.payment_method_id);
              const isOverdue = !inv.is_paid && inv.due_date < today;
              const isExpanded = expandedId === inv.id;
              return (
                <article key={inv.id} className="brut-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className="inline-block h-4 w-4 shrink-0 border-2 border-border-brut"
                      style={{ backgroundColor: card?.color ?? inv.payment_method_color ?? "#3B82F6" }}
                    />
                    <div className="min-w-0">
                      <div className="font-display text-sm font-bold uppercase flex items-center gap-2 flex-wrap">
                        <span>{card?.name ?? inv.payment_method_name ?? "Cartão"}</span>
                        <span className="text-text-muted">·</span>
                        <span>Fatura de {formatRefMonth(inv.ref_month)}</span>
                        {inv.is_paid ? (
                          <span className="border border-accent-ok bg-accent-ok/15 px-2 py-0.5 font-display text-[10px] font-bold text-accent-ok">
                            PAGA
                          </span>
                        ) : isOverdue ? (
                          <span className="border border-accent-red bg-accent-red/15 px-2 py-0.5 font-display text-[10px] font-bold text-accent-red">
                            VENCIDA
                          </span>
                        ) : (
                          <span className="border border-border-brut bg-accent-yellow px-2 py-0.5 font-display text-[10px] font-bold text-accent-yellow-fg">
                            EM ABERTO
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-text-muted mt-0.5">
                        Fecha <span className="money">{formatDateBr(inv.closing_date)}</span> · Vence{" "}
                        <span className="money">{formatDateBr(inv.due_date)}</span> ·{" "}
                        {inv.transaction_count}{" "}
                        {inv.transaction_count === 1 ? "lançamento" : "lançamentos"}
                      </div>
                    </div>

                    <div className="ml-auto flex flex-wrap items-center gap-3">
                      <div className="money text-lg font-bold whitespace-nowrap">{formatBRL(inv.total)}</div>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : inv.id)}
                        className="brut-btn-secondary !px-3 !py-1.5 text-xs"
                      >
                        {isExpanded ? "Ocultar" : "Ver compras"}
                      </button>
                      {inv.is_paid ? (
                        <button
                          type="button"
                          disabled={reopenMutation.isPending}
                          onClick={() => reopenMutation.mutate(inv.id)}
                          className="brut-btn-secondary !px-3 !py-1.5 text-xs disabled:opacity-60"
                        >
                          Reabrir
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={payMutation.isPending}
                          onClick={() => payMutation.mutate(inv.id)}
                          className="brut-btn-primary !px-3 !py-1.5 text-xs disabled:opacity-60"
                        >
                          Pagar fatura
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && <InvoiceTransactions invoiceId={inv.id} />}
                </article>
              );
            })}
          </div>
        )}
      </PageShell>
    </>
  );
}

function InvoiceTransactions({ invoiceId }: { invoiceId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["invoice-detail", invoiceId],
    queryFn: async () => (await api.get<InvoiceDetail>(`/invoices/${invoiceId}`)).data,
  });

  if (isLoading) {
    return <div className="brut-skeleton h-12 w-full mt-2" />;
  }

  const txs = data?.transactions ?? [];
  if (!txs.length) {
    return (
      <p className="text-xs text-text-muted border-t border-border-brut/40 pt-3">
        Nenhum lançamento nesta fatura.
      </p>
    );
  }

  return (
    <ul className="border-t-2 border-border-brut/60 pt-3 divide-y divide-border-brut/30">
      {txs.map((t) => (
        <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-xs">
          <div className="min-w-0">
            <span className="money text-text-muted mr-2">{formatDateBr(t.date)}</span>
            <span className="font-semibold">{t.description}</span>
            {t.category_name && (
              <span className="ml-2 text-text-muted">({t.category_name})</span>
            )}
          </div>
          <div className="money font-bold shrink-0">{formatBRL(t.amount)}</div>
        </li>
      ))}
    </ul>
  );
}

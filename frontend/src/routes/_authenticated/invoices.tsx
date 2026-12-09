import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatBRL } from "@/lib/format";
import { todayLocal } from "@/domain/shared";
import { Header, PageShell } from "@/components/Header";
import type { InvoiceBreakdown, InvoiceDetail, InvoiceSummary, PaymentMethod } from "@/types";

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

const BREAKDOWN_LABELS = {
  single: "Avulso",
  installment: "Parceladas",
  subscription: "Assinaturas",
} as const;

/** Subtotal por tipo (valor e contagem), omitindo os tipos zerados. */
function InvoiceBreakdownLine({ breakdown }: { breakdown?: InvoiceBreakdown | null }) {
  if (!breakdown) return null;

  const parts = (Object.keys(BREAKDOWN_LABELS) as Array<keyof typeof BREAKDOWN_LABELS>)
    .map((key) => ({ key, label: BREAKDOWN_LABELS[key], item: breakdown[key] }))
    .filter(({ item }) => item.count > 0);

  if (!parts.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted mt-0.5">
      {parts.map(({ key, label, item }) => (
        <span key={key}>
          {label}: <span className="money">{formatBRL(item.total)}</span> · {item.count}
        </span>
      ))}
    </div>
  );
}

function InvoicesPage() {
  const qc = useQueryClient();
  const [cardFilter, setCardFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "paid">("all");
  const [yearFilter, setYearFilter] = useState<string>("");
  const [monthFilter, setMonthFilter] = useState<string>("");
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

  // Anos distintos de ref_month das faturas carregadas, do mais recente ao mais antigo.
  const years = useMemo(
    () =>
      [...new Set(invoices.map((inv) => inv.ref_month.slice(0, 4)))]
        .filter(Boolean)
        .sort((a, b) => (a < b ? 1 : -1)),
    [invoices],
  );

  const filtered = useMemo(
    () =>
      invoices.filter((inv) => {
        if (yearFilter && inv.ref_month.slice(0, 4) !== yearFilter) return false;
        if (monthFilter && inv.ref_month.slice(5, 7) !== monthFilter) return false;
        return true;
      }),
    [invoices, yearFilter, monthFilter],
  );

  // "Em aberto" considera só as faturas visíveis depois dos filtros de ano/mês.
  const totalOpen = filtered.filter((i) => !i.is_paid).reduce((acc, i) => acc + i.total, 0);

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

          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="brut-input text-xs"
          >
            <option value="">Todos os anos</option>
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>

          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="brut-input text-xs"
          >
            <option value="">Todos os meses</option>
            {MONTH_NAMES.map((name, index) => {
              const value = String(index + 1).padStart(2, "0");
              return (
                <option key={value} value={value}>
                  {name}
                </option>
              );
            })}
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
        ) : filtered.length === 0 ? (
          <section className="brut-card p-6 text-center">
            <p className="text-sm text-text-muted">
              Nenhuma fatura encontrada para este filtro.
            </p>
          </section>
        ) : (
          <div className="space-y-4">
            {filtered.map((inv) => {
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
                        {inv.items_count} {inv.items_count === 1 ? "lançamento" : "lançamentos"}
                      </div>
                      <InvoiceBreakdownLine breakdown={inv.breakdown} />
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
    <>
      <div className="border-t border-border-brut/40 pt-3">
        <InvoiceBreakdownLine breakdown={data?.breakdown} />
      </div>
      <ul className="border-t-2 border-border-brut/60 pt-3 divide-y divide-border-brut/30">
        {txs.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-xs">
            <div className="min-w-0">
              <span className="money text-text-muted mr-2">{formatDateBr(t.date)}</span>
              <span className="font-semibold">{t.description}</span>
              {t.category_name && (
                <span className="ml-2 text-text-muted">({t.category_name})</span>
              )}
              {t.type === "installment" && t.installment_number && t.installment_total && (
                <span className="ml-2 font-mono text-[10px] text-text-muted">
                  {t.installment_number}/{t.installment_total}
                </span>
              )}
              {t.type === "subscription" && (
                <span className="ml-2 border border-border-brut bg-accent-yellow px-1.5 py-0.5 font-display text-[10px] font-bold text-accent-yellow-fg">
                  Assinatura
                </span>
              )}
            </div>
            <div className="money font-bold shrink-0">{formatBRL(t.amount)}</div>
          </li>
        ))}
      </ul>
    </>
  );
}

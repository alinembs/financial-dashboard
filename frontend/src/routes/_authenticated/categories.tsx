import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Category, PaymentMethod, PaymentMethodType } from "@/types";
import { Header, PageShell } from "@/components/Header";

export const Route = createFileRoute("/_authenticated/categories")({
  ssr: false,
  component: ManagePage,
});

const PM_TYPES: { value: PaymentMethodType; label: string }[] = [
  { value: "credit_card", label: "Cartão de crédito" },
  { value: "debit", label: "Cartão de débito" },
  { value: "cash", label: "Dinheiro" },
  { value: "pix", label: "Pix" },
  { value: "other", label: "Outro" },
];

// Substitua a função ManagePage:
function ManagePage() {
  return (
    <>
      <Header />
      <PageShell>
        <div className="flex justify-center">
          <h1 className="font-display text-xl font-bold uppercase"> 📋 Gerenciar</h1>
        </div>

        <CategoriesPanel />
        <PaymentMethodsPanel />
      </PageShell>
    </>
  );
}
function CategoriesPanel() {
  const qc = useQueryClient();
  const { data: items = [] } = useQuery({
    queryKey: ["categories"],
    queryFn: async () => (await api.get<Category[]>("/categories")).data,
  });
  const [name, setName] = useState("");
  const [color, setColor] = useState("#F5D800");
  const [icon, setIcon] = useState("");

  const create = useMutation({
    mutationFn: async () => (await api.post("/categories", { name, color, icon })).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["categories"] });
      setName("");
      setIcon("");
      setColor("#F5D800");
    },
  });
  const update = useMutation({
    mutationFn: async (c: Category) => (await api.put(`/categories/${c.id}`, c)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["categories"] }),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => api.delete(`/categories/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["categories"] }),
  });

  return (
    <section className="brut-card p-5">
      <h2 className="font-display text-sm font-bold uppercase tracking-wider text-text-muted">Categorias</h2>

      <ul className="mt-4 divide-y-[1px] divide-border-brut/40">
        {items.map((c) => (
          <CategoryRow key={c.id} item={c} onSave={update.mutate} onDelete={() => remove.mutate(c.id)} />
        ))}
        {!items.length && <li className="py-4 font-mono text-xs text-text-muted">// nada por aqui ainda</li>}
      </ul>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
        className="mt-6 grid gap-3 border-t-2 border-border-brut pt-4"
      >
        <div className="grid grid-cols-2 gap-3">
          <input required placeholder="Nome" value={name} onChange={(e) => setName(e.target.value)} className="brut-input" />
          <input placeholder="Ícone (ex: 🍔)" value={icon} onChange={(e) => setIcon(e.target.value)} className="brut-input" />
        </div>
        <div className="flex items-center gap-3">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-10 w-16 border-2 border-border-brut bg-bg-base" />
          <button type="submit" disabled={create.isPending} className="brut-btn-primary text-sm disabled:opacity-60">
            + Adicionar
          </button>
        </div>
      </form>
    </section>
  );
}

function CategoryRow({
  item,
  onSave,
  onDelete,
}: {
  item: Category;
  onSave: (c: Category) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item);
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      {editing ? (
        <>
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="brut-input flex-1" />
          <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} className="h-9 w-12 border-2 border-border-brut" />
          <input value={draft.icon ?? ""} onChange={(e) => setDraft({ ...draft, icon: e.target.value })} placeholder="ícone" className="brut-input w-24" />
          <button onClick={() => { onSave(draft); setEditing(false); }} className="brut-btn-primary !px-2 !py-1 text-xs">OK</button>
        </>
      ) : (
        <>
          <span className="inline-block h-4 w-4 border-2 border-border-brut" style={{ backgroundColor: item.color }} />
          <span className="font-mono text-sm">{item.icon} {item.name}</span>
          <div className="ml-auto flex gap-2">
            <button onClick={() => setEditing(true)} className="brut-btn-secondary !px-2 !py-1 text-xs">Editar</button>
            <button onClick={onDelete} className="brut-btn-destructive !px-2 !py-1 text-xs">Excluir</button>
          </div>
        </>
      )}
    </li>
  );
}

function PaymentMethodsPanel() {
  const qc = useQueryClient();
  const { data: items = [] } = useQuery({
    queryKey: ["payment-methods"],
    queryFn: async () => (await api.get<PaymentMethod[]>("/payment-methods")).data,
  });
  const [name, setName] = useState("");
  const [type, setType] = useState<PaymentMethodType>("credit_card");
  const [color, setColor] = useState("#3B82F6");
  const [closingDay, setClosingDay] = useState("25");
  const [dueDay, setDueDay] = useState("5");
  const [creditLimit, setCreditLimit] = useState("");
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const extractErr = (err: unknown) =>
    (err as { response?: { data?: { error?: string } }; message?: string })?.response?.data?.error ??
    (err instanceof Error ? err.message : "Erro ao salvar");

  const create = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = { name, type, color };
      if (type === "credit_card") {
        payload.closing_day = Number(closingDay);
        payload.due_day = Number(dueDay);
        if (creditLimit.trim() !== "") payload.credit_limit = Number(creditLimit.replace(",", "."));
      }
      return (await api.post("/payment-methods", payload)).data;
    },
    onSuccess: () => {
      setErrMsg(null);
      qc.invalidateQueries({ queryKey: ["payment-methods"] });
      setName("");
      setColor("#3B82F6");
      setType("credit_card");
      setClosingDay("25");
      setDueDay("5");
      setCreditLimit("");
    },
    onError: (err) => setErrMsg(extractErr(err)),
  });
  const update = useMutation({
    mutationFn: async (p: PaymentMethod) =>
      (
        await api.put(`/payment-methods/${p.id}`, {
          name: p.name,
          type: p.type,
          color: p.color,
          closing_day: p.type === "credit_card" ? p.closing_day : null,
          due_day: p.type === "credit_card" ? p.due_day : null,
          credit_limit: p.type === "credit_card" ? p.credit_limit : null,
        })
      ).data,
    onSuccess: () => {
      setErrMsg(null);
      qc.invalidateQueries({ queryKey: ["payment-methods"] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
    },
    onError: (err) => setErrMsg(extractErr(err)),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => api.delete(`/payment-methods/${id}`),
    onSuccess: () => {
      setErrMsg(null);
      qc.invalidateQueries({ queryKey: ["payment-methods"] });
    },
    onError: (err) => setErrMsg(extractErr(err)),
  });

  return (
    <section className="brut-card p-5">
      <h2 className="font-display text-sm font-bold uppercase tracking-wider text-text-muted">
        Formas de pagamento e cartões
      </h2>

      {errMsg && (
        <p className="mt-3 border-2 border-accent-red bg-accent-red/10 px-3 py-2 font-mono text-xs text-accent-red">
          {errMsg}
        </p>
      )}

      <ul className="mt-4 divide-y-[1px] divide-border-brut/40">
        {items.map((p) => (
          <PaymentRow key={p.id} item={p} onSave={update.mutate} onDelete={() => remove.mutate(p.id)} />
        ))}
        {!items.length && <li className="py-4 font-mono text-xs text-text-muted">// nada por aqui ainda</li>}
      </ul>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
        className="mt-6 grid gap-3 border-t-2 border-border-brut pt-4"
      >
        <div className="grid grid-cols-2 gap-3">
          <input
            required
            placeholder="Nome (ex: Nubank)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="brut-input"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as PaymentMethodType)}
            className="brut-input"
          >
            {PM_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        {type === "credit_card" && (
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-display text-[10px] font-bold uppercase text-text-muted mb-1">
                Dia fechamento *
              </label>
              <input
                type="number"
                required
                min={1}
                max={31}
                value={closingDay}
                onChange={(e) => setClosingDay(e.target.value)}
                className="brut-input w-full"
              />
            </div>
            <div>
              <label className="block font-display text-[10px] font-bold uppercase text-text-muted mb-1">
                Dia vencimento *
              </label>
              <input
                type="number"
                required
                min={1}
                max={31}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="brut-input w-full"
              />
            </div>
            <div>
              <label className="block font-display text-[10px] font-bold uppercase text-text-muted mb-1">
                Limite (R$)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                placeholder="Opcional"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                className="brut-input w-full"
              />
            </div>
          </div>
        )}

        <div className="flex items-center gap-3">
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="h-10 w-16 border-2 border-border-brut bg-bg-base"
          />
          <button
            type="submit"
            disabled={create.isPending}
            className="brut-btn-primary ml-auto text-sm disabled:opacity-60"
          >
            + Adicionar
          </button>
        </div>
      </form>
    </section>
  );
}

function PaymentRow({
  item,
  onSave,
  onDelete,
}: {
  item: PaymentMethod;
  onSave: (p: PaymentMethod) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item);
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      {editing ? (
        <div className="w-full space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              className="brut-input flex-1"
            />
            <select
              value={draft.type}
              onChange={(e) => setDraft({ ...draft, type: e.target.value as PaymentMethodType })}
              className="brut-input w-40"
            >
              {PM_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          {draft.type === "credit_card" && (
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                min={1}
                max={31}
                placeholder="Fechamento"
                value={draft.closing_day ?? ""}
                onChange={(e) =>
                  setDraft({ ...draft, closing_day: e.target.value ? Number(e.target.value) : null })
                }
                className="brut-input text-xs"
              />
              <input
                type="number"
                min={1}
                max={31}
                placeholder="Vencimento"
                value={draft.due_day ?? ""}
                onChange={(e) =>
                  setDraft({ ...draft, due_day: e.target.value ? Number(e.target.value) : null })
                }
                className="brut-input text-xs"
              />
              <input
                type="number"
                min={0}
                step="0.01"
                placeholder="Limite R$"
                value={draft.credit_limit ?? ""}
                onChange={(e) =>
                  setDraft({ ...draft, credit_limit: e.target.value ? Number(e.target.value) : null })
                }
                className="brut-input text-xs"
              />
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            {draft.type === "credit_card" && (
              <span className="font-mono text-[10px] text-text-muted">
                Alterar fechamento recalcula apenas faturas em aberto.
              </span>
            )}
            <div className="ml-auto flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraft(item);
                  setEditing(false);
                }}
                className="brut-btn-secondary !px-2 !py-1 text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onSave(draft);
                  setEditing(false);
                }}
                className="brut-btn-primary !px-2 !py-1 text-xs"
              >
                Salvar
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <span
            className="inline-block h-4 w-4 shrink-0 border-2 border-border-brut"
            style={{ backgroundColor: item.color || "#3B82F6" }}
          />
          <div className="font-mono text-sm">
            <div>
              {item.name}
              <span className="ml-2 text-xs text-text-muted">
                · {PM_TYPES.find((t) => t.value === item.type)?.label}
              </span>
            </div>
            {item.type === "credit_card" && item.closing_day && item.due_day && (
              <div className="text-[11px] text-text-muted">
                Fecha dia {item.closing_day} · Vence dia {item.due_day}
                {item.credit_limit != null ? ` · Limite R$ ${item.credit_limit.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : ""}
              </div>
            )}
          </div>
          <div className="ml-auto flex gap-2">
            {item.is_default ? (
              <span className="border border-border-brut px-2 py-0.5 font-mono text-[10px] uppercase text-text-muted">
                Padrão
              </span>
            ) : (
              <>
                <button
                  onClick={() => {
                    setDraft(item);
                    setEditing(true);
                  }}
                  className="brut-btn-secondary !px-2 !py-1 text-xs"
                >
                  Editar
                </button>
                <button onClick={onDelete} className="brut-btn-destructive !px-2 !py-1 text-xs">
                  Excluir
                </button>
              </>
            )}
          </div>
        </>
      )}
    </li>
  );
}

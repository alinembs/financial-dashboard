import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Category, PaymentMethod, PaymentMethodType } from "@/types";
import { Sidebar } from "@/components/Sidebar";

export const Route = createFileRoute("/_authenticated/categories")({
  ssr: false,
  component: ManagePage,
});

const PM_TYPES: { value: PaymentMethodType; label: string }[] = [
  { value: "credit_card", label: "Cartão de crédito" },
  { value: "debit_card", label: "Cartão de débito" },
  { value: "cash", label: "Dinheiro" },
  { value: "pix", label: "Pix" },
  { value: "other", label: "Outro" },
];

// Substitua a função ManagePage:
function ManagePage() {
  return (
    <div className="min-h-screen">
      {/* Header fixo simples — sem navegação de mês */}
      <header className="sticky top-0 z-40 border-b-2 border-border-brut bg-bg-base">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 md:px-6">
          <h1 className="font-display text-xl font-bold uppercase">Gerenciar</h1>
          <Link to="/dashboard" className="brut-btn-secondary text-xs">← Dashboard</Link>
        </div>
      </header>
      <main className="mx-auto grid max-w-5xl gap-6 px-4 py-6 md:grid-cols-2 md:px-6 md:py-8 pb-20 md:pb-8">
        <CategoriesPanel />
        <PaymentMethodsPanel />
      </main>
    </div>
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
  const [icon, setIcon] = useState("");

  const create = useMutation({
    mutationFn: async () => (await api.post("/payment-methods", { name, type, color, icon })).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["payment-methods"] });
      setName(""); setIcon(""); setColor("#3B82F6"); setType("credit_card");
    },
  });
  const update = useMutation({
    mutationFn: async (p: PaymentMethod) => (await api.put(`/payment-methods/${p.id}`, p)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["payment-methods"] }),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => api.delete(`/payment-methods/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["payment-methods"] }),
  });

  return (
    <section className="brut-card p-5">
      <h2 className="font-display text-sm font-bold uppercase tracking-wider text-text-muted">Formas de pagamento</h2>

      <ul className="mt-4 divide-y-[1px] divide-border-brut/40">
        {items.map((p) => (
          <PaymentRow key={p.id} item={p} onSave={update.mutate} onDelete={() => remove.mutate(p.id)} />
        ))}
        {!items.length && <li className="py-4 font-mono text-xs text-text-muted">// nada por aqui ainda</li>}
      </ul>

      <form
        onSubmit={(e) => { e.preventDefault(); create.mutate(); }}
        className="mt-6 grid gap-3 border-t-2 border-border-brut pt-4"
      >
        <div className="grid grid-cols-2 gap-3">
          <input required placeholder="Nome" value={name} onChange={(e) => setName(e.target.value)} className="brut-input" />
          <select value={type} onChange={(e) => setType(e.target.value as PaymentMethodType)} className="brut-input">
            {PM_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-3">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-10 w-16 border-2 border-border-brut bg-bg-base" />
          <input placeholder="ícone" value={icon} onChange={(e) => setIcon(e.target.value)} className="brut-input flex-1" />
          <button type="submit" disabled={create.isPending} className="brut-btn-primary text-sm disabled:opacity-60">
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
        <>
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="brut-input flex-1" />
          <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as PaymentMethodType })} className="brut-input w-40">
            {PM_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <button onClick={() => { onSave(draft); setEditing(false); }} className="brut-btn-primary !px-2 !py-1 text-xs">OK</button>
        </>
      ) : (
        <>
          <span className="inline-block h-4 w-4 border-2 border-border-brut" style={{ backgroundColor: item.color || "#3B82F6" }} />
          <div className="font-mono text-sm">
            {item.icon} {item.name}
            <span className="ml-2 text-xs text-text-muted">· {PM_TYPES.find(t => t.value === item.type)?.label}</span>
          </div>
          <div className="ml-auto flex gap-2">
            <button onClick={() => setEditing(true)} className="brut-btn-secondary !px-2 !py-1 text-xs">Editar</button>
            <button onClick={onDelete} className="brut-btn-destructive !px-2 !py-1 text-xs">Excluir</button>
          </div>
        </>
      )}
    </li>
  );
}

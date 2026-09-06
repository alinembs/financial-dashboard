import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, clearTokens, getApiUrl, getRefreshToken } from "@/lib/api";
import { Header, PageShell } from "@/components/Header";
import type { Transaction } from "@/types";

export const Route = createFileRoute("/_authenticated/settings")({
  ssr: false,
  component: SettingsPage,
});

interface Me {
  id: string;
  email: string;
  created_at: string;
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="brut-card p-5">
      <h2 className="font-display text-sm font-bold uppercase tracking-wider text-text-muted">
        {title}
      </h2>
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block font-display text-xs font-bold uppercase tracking-widest mb-1 text-text-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

function SettingsPage() {
  return (
    <>
      <Header />
      <PageShell>
        <div className="flex justify-center">
          <h1 className="font-display text-xl font-bold uppercase">⚙️ Configurações</h1>
        </div>
        <ProfileCard />
        <PasswordCard />
        <DataCard />
        <SessionCard />
        <AboutCard />
      </PageShell>
    </>
  );
}

/* ─── Perfil ─────────────────────────────────────────────────── */
function ProfileCard() {
  const { data: me, isLoading } = useQuery({
    queryKey: ["auth-me"],
    queryFn: async () => (await api.get<Me>("/auth/me")).data,
    staleTime: 300_000,
  });

  return (
    <Card title="Perfil">
      {isLoading ? (
        <p className="font-mono text-xs text-text-muted">carregando…</p>
      ) : me ? (
        <dl className="space-y-2 font-mono text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-text-muted">Email</dt>
            <dd className="font-bold break-all text-right">{me.email}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-text-muted">Conta criada em</dt>
            <dd>{new Date(me.created_at).toLocaleDateString("pt-BR")}</dd>
          </div>
        </dl>
      ) : (
        <p className="font-mono text-xs text-text-muted">não foi possível carregar o perfil</p>
      )}
    </Card>
  );
}

/* ─── Trocar senha ───────────────────────────────────────────── */
function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");

  const change = useMutation({
    mutationFn: async () =>
      (
        await api.put("/auth/password", {
          current_password: current,
          new_password: next,
        })
      ).data,
    onSuccess: () => {
      setCurrent("");
      setNext("");
      setConfirm("");
    },
  });

  const mismatch = next.length > 0 && confirm.length > 0 && next !== confirm;
  const apiError =
    change.error instanceof Error
      ? (change.error as Error & { response?: { data?: { error?: string } } }).response?.data?.error
      : undefined;
  const msg =
    change.isSuccess && !change.isPending
      ? {
          ok: true as const,
          text: "Senha alterada! Outros dispositivos precisarão entrar de novo.",
        }
      : change.isError
        ? {
            ok: false as const,
            text: apiError ?? "Falha ao trocar a senha",
          }
        : mismatch
          ? { ok: false as const, text: "A confirmação não confere com a nova senha." }
          : null;

  return (
    <Card title="Trocar senha">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!mismatch) change.mutate();
        }}
      >
        <Field label="Senha atual">
          <input
            type="password"
            required
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            className="brut-input"
          />
        </Field>
        <Field label="Nova senha (8+ chars, maiúscula, minúscula e número)">
          <input
            type="password"
            required
            minLength={8}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            className="brut-input"
          />
        </Field>
        <Field label="Confirmar nova senha">
          <input
            type="password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            className="brut-input"
          />
        </Field>
        {msg && (
          <p className="font-mono text-xs" style={{ color: msg.ok ? "#10B981" : "#FF3B3B" }}>
            {msg.text}
          </p>
        )}
        <button
          type="submit"
          disabled={change.isPending || mismatch}
          className="brut-btn-primary text-sm disabled:opacity-60"
        >
          {change.isPending ? "Trocando…" : "Trocar senha"}
        </button>
      </form>
    </Card>
  );
}

/* ─── Dados: exportar CSV ────────────────────────────────────── */
function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(";"), ...rows.map((r) => cols.map((c) => esc(r[c])).join(";"))].join("\n");
}

function DataCard() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function exportCsv() {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.get<Transaction[]>("/transactions");
      const blob = new Blob([toCsv(data as unknown as Record<string, unknown>[])], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `transacoes-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Falha ao exportar. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Meus dados">
      <p className="font-mono text-xs text-text-muted">
        Baixe todas as suas transações em CSV (abre no Excel).
      </p>
      {error && (
        <p className="font-mono text-xs" style={{ color: "#FF3B3B" }}>
          {error}
        </p>
      )}
      <button
        onClick={exportCsv}
        disabled={busy}
        className="brut-btn-secondary text-sm disabled:opacity-60"
      >
        {busy ? "Exportando…" : "⬇ Exportar transações (CSV)"}
      </button>
    </Card>
  );
}

/* ─── Sessão ─────────────────────────────────────────────────── */
function SessionCard() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);

  async function logout() {
    setLeaving(true);
    try {
      await api.post("/auth/logout", { refresh_token: getRefreshToken() });
    } catch {
      // logout é idempotente no backend — limpa local de qualquer jeito
    } finally {
      clearTokens();
      qc.clear();
      navigate({ to: "/login" });
    }
  }

  return (
    <Card title="Sessão">
      <p className="font-mono text-xs text-text-muted">
        Encerra a sessão neste dispositivo (revoga o refresh token no servidor).
      </p>
      <button
        onClick={logout}
        disabled={leaving}
        className="brut-btn-destructive text-sm disabled:opacity-60"
      >
        {leaving ? "Saindo…" : "Sair da conta"}
      </button>
    </Card>
  );
}

/* ─── Sobre ──────────────────────────────────────────────────── */
function AboutCard() {
  return (
    <Card title="Sobre">
      <dl className="space-y-2 font-mono text-xs text-text-muted">
        <div className="flex justify-between gap-4">
          <dt>Lupa Finanças</dt>
          <dd>controle pessoal · neo-brutalista</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt>API</dt>
          <dd className="break-all text-right">{getApiUrl()}</dd>
        </div>
      </dl>
    </Card>
  );
}

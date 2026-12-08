import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { db } from "@/data/db";
import { exportBackup, importBackup } from "@/data/backup";
import { todayLocal } from "@/domain/shared";
import { Header, PageShell } from "@/components/Header";
import type { Transaction } from "@/types";

export const Route = createFileRoute("/_authenticated/settings")({
  ssr: false,
  component: SettingsPage,
});

const LAST_BACKUP_KEY = "last_backup_at";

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

function SettingsPage() {
  return (
    <>
      <Header />
      <PageShell>
        <div className="flex justify-center">
          <h1 className="font-display text-xl font-bold uppercase">⚙️ Configurações</h1>
        </div>
        <BackupCard />
        <DataCard />
        <AboutCard />
      </PageShell>
    </>
  );
}

/* ─── Backup e Restauração (JSON) ────────────────────────────── */
function BackupCard() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [lastBackup, setLastBackup] = useState<string | null>(() =>
    typeof window !== "undefined" ? localStorage.getItem(LAST_BACKUP_KEY) : null,
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const daysSinceBackup = lastBackup
    ? Math.floor((Date.now() - new Date(lastBackup).getTime()) / (1000 * 60 * 60 * 24))
    : null;
  const showWarning = daysSinceBackup === null || Number.isNaN(daysSinceBackup) || daysSinceBackup >= 7;

  async function handleExportJson() {
    setBusy(true);
    setFeedback(null);
    try {
      const backup = await exportBackup(db);
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `backup-financas-${todayLocal()}.json`;
      a.click();
      URL.revokeObjectURL(url);

      const now = new Date().toISOString();
      localStorage.setItem(LAST_BACKUP_KEY, now);
      setLastBackup(now);
      setFeedback({ ok: true, text: "Backup JSON exportado! Guarde este arquivo em local seguro." });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Falha ao exportar backup.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleImportJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    const confirmed = window.confirm(
      "Restaurar este backup vai SUBSTITUIR todos os dados atuais neste dispositivo. Deseja continuar?",
    );
    if (!confirmed) return;

    setBusy(true);
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { data?: Record<string, unknown[]> };
      await importBackup(db, parsed);
      await qc.invalidateQueries();
      const totalRows = parsed.data
        ? Object.values(parsed.data).reduce(
            (acc, list) => acc + (Array.isArray(list) ? list.length : 0),
            0,
          )
        : 0;
      setFeedback({
        ok: true,
        text: `Backup restaurado com sucesso (${totalRows} registros importados).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Falha ao restaurar backup.";
      setFeedback({
        ok: false,
        text: msg.startsWith("Backup inválido") ? msg : `Backup inválido: ${msg}`,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Backup e restauração (Offline)">
      <p className="font-mono text-xs text-text-muted">
        Seus dados ficam salvos apenas neste aparelho (IndexedDB). Faça backup regularmente para não perder nada se trocar de celular ou limpar o navegador.
      </p>

      {showWarning && (
        <div className="border-2 border-accent-yellow bg-accent-yellow/10 px-3 py-2 font-mono text-xs text-accent-yellow">
          {lastBackup
            ? `⚠ Último backup há ${daysSinceBackup} dias. Recomendamos exportar um novo backup.`
            : "⚠ Você ainda não fez nenhum backup neste dispositivo."}
        </div>
      )}

      {lastBackup && !showWarning && (
        <p className="font-mono text-xs text-[#10B981]">
          ✓ Último backup em {new Date(lastBackup).toLocaleString("pt-BR")}
        </p>
      )}

      {feedback && (
        <p
          className="font-mono text-xs"
          style={{ color: feedback.ok ? "#10B981" : "#FF3B3B" }}
        >
          {feedback.text}
        </p>
      )}

      <div className="flex flex-wrap gap-3 pt-1">
        <button
          type="button"
          onClick={handleExportJson}
          disabled={busy}
          className="brut-btn-primary text-sm disabled:opacity-60"
        >
          {busy ? "Processando…" : "⬇ Exportar backup (JSON)"}
        </button>

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="brut-btn-secondary text-sm disabled:opacity-60"
        >
          ⬆ Restaurar backup (JSON)
        </button>

        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImportJson}
          className="hidden"
        />
      </div>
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
      a.download = `transacoes-${todayLocal()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Falha ao exportar. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Exportar planilha">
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

/* ─── Sobre ──────────────────────────────────────────────────── */
function AboutCard() {
  return (
    <Card title="Sobre">
      <dl className="space-y-2 font-mono text-xs">
        <div className="flex justify-between gap-4">
          <dt className="text-text-muted">Modo</dt>
          <dd className="font-bold text-right">PWA 100% Offline (IndexedDB local)</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-text-muted">Competência de cartão</dt>
          <dd className="text-right">Mês de vencimento da fatura</dd>
        </div>
      </dl>
    </Card>
  );
}

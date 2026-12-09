import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { db, TABLE_NAMES } from "@/data/db";
import { exportBackup, importBackup } from "@/data/backup";
import { todayLocal } from "@/domain/shared";
import { useAppTheme, type AppTheme } from "@/lib/theme";
import { Header, PageShell } from "@/components/Header";
import { disablePeriodicSync, enablePeriodicSync } from "@/lib/reminders";
import {
  DEFAULT_REMINDER_PREFS,
  loadPrefs,
  MAX_DAYS_AHEAD,
  MIN_DAYS_AHEAD,
  savePrefs,
  type ReminderPrefs,
} from "@/lib/reminderStore";
import type { Transaction } from "@/types";

export const Route = createFileRoute("/_authenticated/settings")({
  ssr: false,
  component: SettingsPage,
});

const LAST_BACKUP_KEY = "last_backup_at";
const MAX_BACKUP_BYTES = 10 * 1024 * 1024; // 10 MB

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="brut-card p-4 md:p-5">
      <h2 className="font-display text-xs font-bold uppercase tracking-wider text-text-muted">
        {title}
      </h2>
      <div className="mt-3.5 space-y-3">{children}</div>
    </section>
  );
}

function SettingsPage() {
  return (
    <>
      <Header />
      <PageShell>
        <div>
          <h1 className="font-display text-xl font-bold uppercase">Ajustes</h1>
          <p className="text-sm text-text-muted mt-0.5">
            Aparência, backup offline e exportação dos seus dados.
          </p>
        </div>
        <ThemeCard />
        <RemindersCard />
        <BackupCard />
        <DataCard />
        <DangerZoneCard />
        <AboutCard />
      </PageShell>
    </>
  );
}

/* ─── Aparência (Dark Refinado / Claro Papel) ────────────────── */
function ThemeCard() {
  const [theme, setTheme] = useAppTheme();

  const options: Array<{
    value: AppTheme;
    label: string;
    desc: string;
    swatches: string[];
  }> = [
    {
      value: "dark",
      label: "Dark Refinado",
      desc: "Fundo #0D0D0D, bordas claras e destaque amarelo.",
      swatches: ["#0D0D0D", "#181818", "#F0F0F0", "#F5D800"],
    },
    {
      value: "light",
      label: "Claro / Papel",
      desc: "Fundo papel #F4F1EA, tinta #111111. Ideal sob luz do dia.",
      swatches: ["#F4F1EA", "#FFFFFF", "#111111", "#F5D800"],
    },
  ];

  return (
    <Card title="Aparência">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {options.map((opt) => {
          const active = theme === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setTheme(opt.value)}
              className={[
                "text-left p-3.5 border-2 border-border-brut transition-all",
                active
                  ? "bg-accent-yellow text-accent-yellow-fg brut-shadow"
                  : "bg-bg-base text-text-primary",
              ].join(" ")}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-bold uppercase">{opt.label}</span>
                <span className="flex gap-1">
                  {opt.swatches.map((hex) => (
                    <span
                      key={hex}
                      className="inline-block h-3.5 w-3.5 border border-border-brut"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </span>
              </div>
              <p
                className={[
                  "mt-1.5 text-xs",
                  active ? "text-accent-yellow-fg/85" : "text-text-muted",
                ].join(" ")}
              >
                {opt.desc}
              </p>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

/* ─── Lembretes de vencimento (notificações locais) ──────────── */
function RemindersCard() {
  const [prefs, setPrefs] = useState<ReminderPrefs | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const notificationsAvailable = typeof window !== "undefined" && "Notification" in window;

  useEffect(() => {
    let alive = true;
    loadPrefs()
      .then((stored) => {
        if (alive) setPrefs(stored);
      })
      .catch(() => {
        if (alive) setPrefs(DEFAULT_REMINDER_PREFS);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function handleToggle() {
    if (!prefs || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (!prefs.enabled) {
        if (typeof Notification === "undefined") {
          setFeedback({
            ok: false,
            text: "Este navegador não oferece notificações. No iPhone, instale o app na tela de início para habilitar.",
          });
          return;
        }
        const permission =
          Notification.permission === "granted"
            ? "granted"
            : await Notification.requestPermission();
        if (permission !== "granted") {
          // Negado: mantém desligado.
          await savePrefs({ ...prefs, enabled: false });
          setPrefs({ ...prefs, enabled: false });
          setFeedback({ ok: false, text: "Permissão de notificação negada. Lembretes desligados." });
          return;
        }
        const next = { ...prefs, enabled: true };
        await savePrefs(next);
        setPrefs(next);
        await enablePeriodicSync();
        setFeedback({ ok: true, text: "Lembretes ativados neste dispositivo." });
        return;
      }

      const next = { ...prefs, enabled: false };
      await savePrefs(next);
      setPrefs(next);
      await disablePeriodicSync();
      setFeedback({ ok: true, text: "Lembretes desativados." });
    } catch {
      setFeedback({ ok: false, text: "Não foi possível salvar a preferência." });
    } finally {
      setBusy(false);
    }
  }

  async function handleDaysChange(value: string) {
    if (!prefs || value.trim() === "") return;
    const parsed = Math.trunc(Number(value));
    const days = Number.isFinite(parsed)
      ? Math.min(MAX_DAYS_AHEAD, Math.max(MIN_DAYS_AHEAD, parsed))
      : prefs.daysAhead;
    if (days === prefs.daysAhead) return;
    const next = { ...prefs, daysAhead: days };
    setPrefs(next);
    try {
      await savePrefs(next);
    } catch {
      setFeedback({ ok: false, text: "Não foi possível salvar a antecedência." });
    }
  }

  return (
    <Card title="Lembretes de vencimento">
      <p className="text-sm text-text-muted">
        Avisos locais (sem servidor) para faturas e dívidas a vencer, checados ao abrir o app e ao
        voltar para ele — no máximo um aviso por item por dia.
      </p>

      {!notificationsAvailable && (
        <div className="border-2 border-border-brut bg-accent-yellow/15 px-3 py-2 text-xs font-medium text-text-primary">
          Este navegador não expõe notificações nesta aba. No iPhone, só funciona com o app
          instalado na tela de início.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleToggle}
          disabled={!prefs || busy || !notificationsAvailable}
          className={
            prefs?.enabled
              ? "brut-btn-primary text-xs disabled:opacity-60"
              : "brut-btn-secondary text-xs disabled:opacity-60"
          }
        >
          {prefs === null ? "Carregando…" : prefs.enabled ? "Lembretes ativados" : "Ativar lembretes"}
        </button>

        <label className="flex items-center gap-2 text-xs font-medium text-text-muted">
          Antecedência
          <input
            type="number"
            min={MIN_DAYS_AHEAD}
            max={MAX_DAYS_AHEAD}
            step={1}
            value={prefs?.daysAhead ?? DEFAULT_REMINDER_PREFS.daysAhead}
            onChange={(event) => void handleDaysChange(event.target.value)}
            disabled={!prefs}
            className="brut-input w-20 text-center"
          />
          dias
        </label>
      </div>

      {feedback && (
        <p className={`text-xs font-medium ${feedback.ok ? "text-accent-ok" : "text-accent-red"}`}>
          {feedback.text}
        </p>
      )}
    </Card>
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
      setFeedback({ ok: true, text: "Backup JSON exportado. Guarde o arquivo em local seguro." });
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

    if (file.size > MAX_BACKUP_BYTES) {
      setFeedback({
        ok: false,
        text: "Arquivo muito grande (limite de 10 MB).",
      });
      return;
    }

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
    <Card title="Backup e restauração">
      <p className="text-sm text-text-muted">
        Seus dados ficam salvos apenas neste aparelho (IndexedDB). Exporte um backup regularmente para não perder nada ao trocar de celular.
      </p>

      {showWarning && (
        <div className="border-2 border-border-brut bg-accent-yellow/15 px-3 py-2 text-xs font-medium text-text-primary">
          {lastBackup
            ? `Último backup há ${daysSinceBackup} dias. Recomendamos exportar um novo arquivo.`
            : "Nenhum backup exportado ainda neste dispositivo."}
        </div>
      )}

      {lastBackup && !showWarning && (
        <p className="text-xs font-medium text-accent-ok">
          Último backup em{" "}
          <span className="money">{new Date(lastBackup).toLocaleString("pt-BR")}</span>
        </p>
      )}

      {feedback && (
        <p className={`text-xs font-medium ${feedback.ok ? "text-accent-ok" : "text-accent-red"}`}>
          {feedback.text}
        </p>
      )}

      <div className="flex flex-wrap gap-3 pt-1">
        <button
          type="button"
          onClick={handleExportJson}
          disabled={busy}
          className="brut-btn-primary text-xs disabled:opacity-60"
        >
          {busy ? "Processando…" : "Exportar backup (JSON)"}
        </button>

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="brut-btn-secondary text-xs disabled:opacity-60"
        >
          Restaurar backup (JSON)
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
    let s = v === null || v === undefined ? "" : String(v);
    // Neutraliza fórmulas de planilha (CSV Formula Injection)
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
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
      setError("Falha ao exportar. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Exportar planilha">
      <p className="text-sm text-text-muted">
        Baixe todas as suas transações em CSV para abrir no Excel ou Google Sheets.
      </p>
      {error && <p className="text-xs font-medium text-accent-red">{error}</p>}
      <button
        onClick={exportCsv}
        disabled={busy}
        className="brut-btn-secondary text-xs disabled:opacity-60"
      >
        {busy ? "Exportando…" : "Exportar transações (CSV)"}
      </button>
    </Card>
  );
}

/* ─── Zona de perigo: apagar todos os dados locais ───────────── */
function DangerZoneCard() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function handleWipeAll() {
    const first = window.confirm(
      "Isso vai APAGAR PERMANENTEMENTE todos os seus lançamentos, faturas, cartões, metas e dívidas deste dispositivo. Recomendamos exportar um backup antes. Continuar?",
    );
    if (!first) return;

    const second = window.confirm(
      "Confirmação final: deseja realmente zerar todo o banco de dados local?",
    );
    if (!second) return;

    setBusy(true);
    setFeedback(null);
    try {
      await db.transaction(
        "rw",
        [...TABLE_NAMES.map((name) => db.table(name)), db.meta],
        async () => {
          for (const name of TABLE_NAMES) {
            await db.table(name).clear();
          }
          // Zera as marcas de seed: o próximo boot volta a criar Pix/Débito/Dinheiro.
          await db.meta.clear();
        },
      );
      localStorage.removeItem(LAST_BACKUP_KEY);
      localStorage.removeItem("lupa_onboarded");
      await qc.invalidateQueries();
      setFeedback("Todos os dados locais foram apagados deste dispositivo.");
    } catch {
      setFeedback("Falha ao apagar os dados locais.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Exclusão de dados">
      <p className="text-sm text-text-muted">
        Apaga permanentemente todos os dados financeiros armazenados neste aparelho (IndexedDB).
      </p>
      {feedback && <p className="text-xs font-medium text-accent-red">{feedback}</p>}
      <button
        type="button"
        onClick={handleWipeAll}
        disabled={busy}
        className="brut-btn-destructive text-xs disabled:opacity-60"
      >
        {busy ? "Apagando…" : "Apagar todos os dados deste dispositivo"}
      </button>
    </Card>
  );
}

/* ─── Sobre ──────────────────────────────────────────────────── */
function AboutCard() {
  return (
    <Card title="Sobre">
      <dl className="space-y-2 text-xs">
        <div className="flex justify-between gap-4">
          <dt className="text-text-muted">Armazenamento</dt>
          <dd className="font-semibold text-right">100% Offline (IndexedDB local)</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-text-muted">Competência de cartão</dt>
          <dd className="text-right">Mês de vencimento da fatura</dd>
        </div>
      </dl>
    </Card>
  );
}

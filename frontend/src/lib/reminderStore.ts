/**
 * Persistência dos lembretes de vencimento em IndexedDB "cru".
 *
 * - Banco próprio `financial-dashboard-reminders`: preferências (`prefs`) e
 *   histórico de envio (`sent_log`).
 * - Banco do app (`financial-dashboard`, ver DB_NAME em src/data/db.ts) lido
 *   SOMENTE em modo leitura, sem versão explícita.
 *
 * Não importa Dexie: este módulo também entra no bundle do service worker
 * (via scripts/build-sw.mjs), onde só existe IndexedDB/DOM.
 */

import type {
  ReminderInvoiceInput,
  ReminderLegalInput,
  ReminderPhysicalInput,
  RemindersInput,
} from "../domain/reminders";

export const REMINDERS_DB_NAME = "financial-dashboard-reminders";

// Espelha DB_NAME/TABLE_NAMES de src/data/db.ts — sem importar Dexie no worker.
const APP_DB_NAME = "financial-dashboard";
const APP_INVOICES = "invoices";
const APP_PAYMENT_METHODS = "payment_methods";
const APP_PHYSICAL_DEBTORS = "physical_debtors";
const APP_LEGAL_DEBTORS = "legal_debtors";

const PREFS_STORE = "prefs";
const SENT_LOG_STORE = "sent_log";
const PREFS_KEY = "prefs";
const DB_VERSION = 1;

export const MIN_DAYS_AHEAD = 1;
export const MAX_DAYS_AHEAD = 30;

export interface ReminderPrefs {
  enabled: boolean;
  daysAhead: number;
}

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = { enabled: false, daysAhead: 3 };

/** Normaliza o que veio do banco (ou de um backup antigo) para o contrato. */
export function normalizePrefs(raw: unknown): ReminderPrefs {
  const value = (raw ?? {}) as { enabled?: unknown; daysAhead?: unknown };
  const days = Number(value.daysAhead);
  return {
    enabled: value.enabled === true,
    daysAhead: Number.isFinite(days)
      ? Math.min(MAX_DAYS_AHEAD, Math.max(MIN_DAYS_AHEAD, Math.trunc(days)))
      : DEFAULT_REMINDER_PREFS.daysAhead,
  };
}

function openRemindersDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(REMINDERS_DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PREFS_STORE)) {
        db.createObjectStore(PREFS_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(SENT_LOG_STORE)) {
        db.createObjectStore(SENT_LOG_STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(request.error);
  });
}

async function readOne<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openRemindersDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const request = db.transaction(store, "readonly").objectStore(store).get(key);
      request.onsuccess = () => resolve(request.result as T | undefined);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function readAllRows<T>(store: string): Promise<T[]> {
  const db = await openRemindersDb();
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const request = db.transaction(store, "readonly").objectStore(store).getAll();
      request.onsuccess = () => resolve((request.result ?? []) as T[]);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function putRow(store: string, value: unknown): Promise<void> {
  const db = await openRemindersDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(store, "readwrite");
      transaction.objectStore(store).put(value);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function loadPrefs(): Promise<ReminderPrefs> {
  return normalizePrefs(await readOne<{ key: string }>(PREFS_STORE, PREFS_KEY));
}

export async function savePrefs(prefs: ReminderPrefs): Promise<void> {
  const normalized = normalizePrefs(prefs);
  await putRow(PREFS_STORE, { key: PREFS_KEY, ...normalized });
}

/** Histórico de envio: chave do lembrete -> "YYYY-MM-DD" do último aviso. */
export async function loadSentLog(): Promise<Record<string, string>> {
  const rows = await readAllRows<{ key?: unknown; sent_on?: unknown }>(SENT_LOG_STORE);
  const log: Record<string, string> = {};
  for (const row of rows) {
    if (typeof row?.key === "string" && typeof row.sent_on === "string") {
      log[row.key] = row.sent_on;
    }
  }
  return log;
}

/** Entradas do histórico mais antigas que isso são descartadas a cada gravação. */
const SENT_LOG_RETENTION_DAYS = 60;

function daysBefore(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(y, m - 1, d - days);
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}

/** Grava o envio e poda entradas antigas, para o histórico não crescer sem limite. */
export async function markReminderSent(key: string, today: string): Promise<void> {
  const cutoff = daysBefore(today, SENT_LOG_RETENTION_DAYS);
  const db = await openRemindersDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(SENT_LOG_STORE, "readwrite");
      const store = transaction.objectStore(SENT_LOG_STORE);
      store.put({ key, sent_on: today });
      const cursorRequest = store.openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        const sentOn = (cursor.value as { sent_on?: unknown } | undefined)?.sent_on;
        if (typeof sentOn !== "string" || sentOn < cutoff) cursor.delete();
        cursor.continue();
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Lê o banco do app (só leitura, sem versão). Retorna `null` quando o banco
 * ainda não existe/tabelas ausentes ou quando o navegador dispara
 * `onupgradeneeded` (não criamos nada e não notificamos).
 */
export async function loadAppReminderData(): Promise<RemindersInput | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value: RemindersInput | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(APP_DB_NAME);
    } catch {
      done(null);
      return;
    }

    request.onupgradeneeded = () => {
      // Banco inexistente (app nunca abriu): aborta o upgrade e não notifica.
      try {
        request.transaction?.abort();
      } catch {
        /* transação já encerrada */
      }
      done(null);
    };
    request.onerror = () => done(null);
    request.onblocked = () => done(null);

    request.onsuccess = () => {
      const db = request.result;
      // Não segura um upgrade de versão do Dexie enquanto lê.
      db.onversionchange = () => db.close();
      const stores = [
        APP_INVOICES,
        APP_PAYMENT_METHODS,
        APP_PHYSICAL_DEBTORS,
        APP_LEGAL_DEBTORS,
      ].filter((name) => Array.from(db.objectStoreNames).includes(name));
      if (stores.length === 0) {
        db.close();
        done(null);
        return;
      }

      readAppData(db, stores)
        .then(done)
        .catch(() => done(null))
        .finally(() => db.close());
    };
  });
}

async function readAppData(db: IDBDatabase, stores: string[]): Promise<RemindersInput> {
  const read = <T>(store: string): Promise<T[]> =>
    new Promise((resolve, reject) => {
      const request = db.transaction(store, "readonly").objectStore(store).getAll();
      request.onsuccess = () => resolve((request.result ?? []) as T[]);
      request.onerror = () => reject(request.error);
    });

  const readOptional = <T>(store: string): Promise<T[]> =>
    stores.includes(store) ? read<T>(store) : Promise.resolve<T[]>([]);

  const [invoices, paymentMethods, physicalDebtors, legalDebtors] = await Promise.all([
    readOptional<ReminderInvoiceInput>(APP_INVOICES),
    readOptional<{ id: string; name?: string }>(APP_PAYMENT_METHODS),
    readOptional<ReminderPhysicalInput>(APP_PHYSICAL_DEBTORS),
    readOptional<ReminderLegalInput>(APP_LEGAL_DEBTORS),
  ]);

  const cardNames: Record<string, string> = {};
  for (const method of paymentMethods) {
    if (method?.id && typeof method.name === "string") cardNames[method.id] = method.name;
  }

  return { invoices, cardNames, physicalDebtors, legalDebtors };
}

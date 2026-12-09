/**
 * Orquestração dos lembretes de vencimento no lado da página.
 *
 * A decisão de "o que vence" e "o que já foi avisado" é pura
 * (src/domain/reminders); aqui só ligamos isso ao IndexedDB e à Notification.
 * `collectPendingReminders` também é usado pelo service worker.
 */

import { todayLocal, type IsoDate } from "../domain/shared";
import { selectDueReminders, shouldNotify, type Reminder } from "../domain/reminders";
import {
  loadAppReminderData,
  loadPrefs,
  loadSentLog,
  markReminderSent,
} from "./reminderStore";

/** Evita despejar dezenas de notificações quando há muitas dívidas atrasadas. */
export const MAX_NOTIFICATIONS_PER_RUN = 3;

export const PERIODIC_SYNC_TAG = "fd-reminders";
const PERIODIC_SYNC_INTERVAL_MS = 12 * 60 * 60 * 1000;
const NOTIFICATION_ICON = "/icons/icon-192.png";

/**
 * Lembretes pendentes de aviso hoje (respeita prefs, janela e histórico).
 * Nunca lança: qualquer falha de IndexedDB resulta em lista vazia.
 */
export async function collectPendingReminders(today: IsoDate = todayLocal()): Promise<Reminder[]> {
  try {
    const prefs = await loadPrefs();
    if (!prefs.enabled) return [];

    const data = await loadAppReminderData();
    if (!data) return [];

    const due = selectDueReminders(data, today, prefs.daysAhead);
    if (due.length === 0) return [];

    const sentLog = await loadSentLog();
    return due.filter((reminder) => shouldNotify(reminder.key, sentLog, today)).slice(
      0,
      MAX_NOTIFICATIONS_PER_RUN,
    );
  } catch {
    return [];
  }
}

let checking = false;

/**
 * Checagem ao abrir o app e ao voltar ao foco: no máximo 1 aviso por chave por
 * dia (garantido pelo sentLog) e nenhuma sobreposição de execuções.
 */
export async function checkReminders(today: IsoDate = todayLocal()): Promise<void> {
  if (checking) return;
  if (typeof window === "undefined") return;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;

  checking = true;
  try {
    const pending = await collectPendingReminders(today);
    if (pending.length === 0) return;

    const registration =
      "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : undefined;

    for (const reminder of pending) {
      const shown = await showReminder(reminder, registration);
      if (shown) await markReminderSent(reminder.key, today);
    }
  } catch {
    /* lembretes são best-effort */
  } finally {
    checking = false;
  }
}

async function showReminder(
  reminder: Reminder,
  registration: ServiceWorkerRegistration | undefined,
): Promise<boolean> {
  const options: NotificationOptions = {
    body: reminder.body,
    tag: reminder.key,
    data: { url: reminder.url },
    icon: NOTIFICATION_ICON,
  };

  try {
    // Com SW ativo, a notificação é dele (persiste e é reaproveitada pela tag).
    if (registration) {
      await registration.showNotification(reminder.title, options);
      return true;
    }
    new Notification(reminder.title, options);
    return true;
  } catch {
    return false;
  }
}

type PeriodicSyncRegistration = {
  register?: (tag: string, options: { minInterval: number }) => Promise<void>;
  unregister?: (tag: string) => Promise<void>;
};

function periodicSyncOf(
  registration: ServiceWorkerRegistration | undefined,
): PeriodicSyncRegistration | undefined {
  if (!registration || !("periodicSync" in registration)) return undefined;
  return (registration as ServiceWorkerRegistration & { periodicSync?: PeriodicSyncRegistration })
    .periodicSync;
}

/**
 * Periodic Background Sync é best-effort (Chromium com PWA instalado). Só
 * registra se os lembretes estão ligados e a permissão foi concedida.
 */
export async function enablePeriodicSync(
  registration?: ServiceWorkerRegistration,
): Promise<void> {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;

    const prefs = await loadPrefs();
    if (!prefs.enabled) return;

    const target = registration ?? (await navigator.serviceWorker.getRegistration());
    const periodicSync = periodicSyncOf(target);
    if (!periodicSync?.register) return;

    const permissions = (navigator as Navigator & {
      permissions?: { query?: (descriptor: { name: string }) => Promise<{ state: string }> };
    }).permissions;
    const status = await permissions?.query?.({ name: "periodic-background-sync" });
    if (status?.state !== "granted") return;

    await periodicSync.register(PERIODIC_SYNC_TAG, { minInterval: PERIODIC_SYNC_INTERVAL_MS });
  } catch {
    /* sem suporte/permissão: a checagem na página continua funcionando */
  }
}

export async function disablePeriodicSync(): Promise<void> {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration();
    await periodicSyncOf(registration)?.unregister?.(PERIODIC_SYNC_TAG);
  } catch {
    /* best-effort */
  }
}

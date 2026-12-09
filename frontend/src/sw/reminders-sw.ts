/**
 * Bundle auxiliar do service worker (gerado por scripts/build-sw.mjs como IIFE
 * em dist/client/sw-reminders.js e puxado pelo sw.js via importScripts).
 *
 * Responsabilidades:
 * - `periodicsync` (Periodic Background Sync, best-effort): dispara os
 *   lembretes pendentes do dia lendo o IndexedDB direto.
 * - `notificationclick`: foca uma janela do app e navega para a rota do
 *   lembrete (ou abre uma nova).
 *
 * O sw.js continua sendo gerado pelo Workbox (generateSW) — aqui não há
 * precache nem estratégia de cache.
 */

import { todayLocal } from "../domain/shared";
import {
  collectPendingReminders,
  MAX_NOTIFICATIONS_PER_RUN,
  PERIODIC_SYNC_TAG,
} from "../lib/reminders";
import { markReminderSent } from "../lib/reminderStore";

/** Superfície mínima do ServiceWorkerGlobalScope usada aqui (sem lib.webworker). */
interface ReminderWorkerScope {
  location: { origin: string };
  registration: { showNotification(title: string, options?: NotificationOptions): Promise<void> };
  clients: {
    matchAll(options: { type: "window"; includeUncontrolled: boolean }): Promise<
      ReadonlyArray<{ url: string; focus(): Promise<unknown>; navigate(url: string): Promise<unknown> }>
    >;
    openWindow(url: string): Promise<unknown>;
  };
  addEventListener(type: string, listener: (event: Event) => void): void;
  Notification?: { permission: string };
}

interface ExtendableLike {
  waitUntil(promise: Promise<unknown>): void;
}

interface PeriodicSyncEventLike extends Event, ExtendableLike {
  tag?: string;
}

interface NotificationEventLike extends Event, ExtendableLike {
  notification: Notification & { data?: { url?: string } };
}

const worker = self as unknown as ReminderWorkerScope;

const NOTIFICATION_ICON = "/icons/icon-192.png";

async function notifyPendingReminders(): Promise<void> {
  try {
    if (worker.Notification?.permission !== "granted") return;

    const today = todayLocal();
    const pending = (await collectPendingReminders(today)).slice(0, MAX_NOTIFICATIONS_PER_RUN);

    for (const reminder of pending) {
      try {
        await worker.registration.showNotification(reminder.title, {
          body: reminder.body,
          tag: reminder.key,
          data: { url: reminder.url },
          icon: NOTIFICATION_ICON,
        });
      } catch {
        return;
      }
      await markReminderSent(reminder.key, today);
    }
  } catch {
    /* sem IndexedDB/permissão: próxima checagem tenta de novo */
  }
}

async function openReminder(url: string): Promise<void> {
  const target = new URL(url, worker.location.origin).href;
  try {
    const windows = await worker.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find((client) => client.url.startsWith(worker.location.origin));
    if (existing) {
      await existing.focus();
      await existing.navigate(target);
      return;
    }
  } catch {
    /* sem lead clients: abre uma janela nova abaixo */
  }
  try {
    await worker.clients.openWindow(target);
  } catch {
    /* ignore */
  }
}

worker.addEventListener("periodicsync", (event) => {
  const periodicEvent = event as PeriodicSyncEventLike;
  if (periodicEvent.tag !== PERIODIC_SYNC_TAG) return;
  periodicEvent.waitUntil(notifyPendingReminders());
});

worker.addEventListener("notificationclick", (event) => {
  const clickEvent = event as NotificationEventLike;
  clickEvent.notification.close();
  const url = clickEvent.notification.data?.url ?? "/";
  clickEvent.waitUntil(openReminder(url));
});

import { KEYS, local } from './storage';
import type { ReminderPlan } from '../platform';
import { api } from './api';
import { useI18n } from './i18n';


const b64ToBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** iOS only allows web push for Home-Screen apps (16.4+). */
export const iosNeedsHomeScreen = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;

const state = (plan: ReminderPlan) => ({
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  reminderTime: plan.time,
  dueCount: plan.dueCount,
  streak: plan.streakDays,
  freezes: plan.freezesAtLast,
  lastReviewDay: plan.lastReviewDay,
  lang: useI18n.getState().lang,
});

/** Closes reminders still showing: they were worded for an older streak, and the app is open now. */
export async function clearShownReminders() {
  if (!pushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    for (const n of (await reg?.getNotifications()) ?? []) if (['due', 'streak', 'weekly'].includes(n.tag)) n.close();
  } catch {
    /* not available */
  }
}

/**
 * Signing out: this device's reminders belong to the account, so end them on the server (while still signed in)
 * and forget the endpoint. The next sync subscribes the same browser subscription again, as a guest.
 */
export async function releaseWebPush() {
  const endpoint = local.get(KEYS.webPushEndpoint);
  if (!endpoint) return;
  await api('/api/push/unsubscribe', { method: 'POST', json: { endpoint } }).catch(() => undefined);
  local.set(KEYS.webPushEndpoint, null);
}

/** Subscribes (asking permission when needed) or updates the server with the latest due count. */
export async function registerWebPush(plan: ReminderPlan): Promise<'scheduled' | 'denied' | 'unsupported'> {
  if (!pushSupported()) return 'unsupported';
  const endpoint = local.get(KEYS.webPushEndpoint);
  if (!plan.enabled) {
    if (endpoint) {
      const reg = await navigator.serviceWorker.ready;
      await (await reg.pushManager.getSubscription())?.unsubscribe();
      await api('/api/push/unsubscribe', { method: 'POST', json: { endpoint } }).catch(() => undefined);
      local.set(KEYS.webPushEndpoint, null);
    }
    return 'scheduled';
  }
  if (endpoint && Notification.permission === 'granted') {
    await api('/api/push/state', { method: 'POST', json: { endpoint, ...state(plan) } }).catch(() => undefined);
    return 'scheduled';
  }
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission !== 'granted') return 'denied';
  const { publicKey } = await api<{ publicKey: string }>('/api/push/vapid');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await api('/api/push/subscribe', { method: 'POST', json: { subscription: { endpoint: json.endpoint, keys: json.keys }, ...state(plan) } });
  local.set(KEYS.webPushEndpoint, json.endpoint);
  return 'scheduled';
}

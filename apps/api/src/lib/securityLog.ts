import type { FastifyBaseLogger } from 'fastify';

/**
 * Security events, one log line each (`security` field), plus a burst alert: when one kind of event
 * piles up inside a minute, a `security burst` warning carries the count so a log alert can match it
 * (Railway: filter `"security burst"`). The counter is in memory: the API runs as one replica, and a
 * restart simply starts the count again, like the rate limiter.
 */
export type SecurityEvent = 'sign_in' | 'sign_in_failed' | 'sign_out_others' | 'account_deleted' | 'push_refused';

const WINDOW_MS = 60_000;
/** Events in one window that count as a burst. Sign-ins are the common one, so they get the most room. */
const BURST_AT: Record<SecurityEvent, number> = { sign_in: 60, sign_in_failed: 20, sign_out_others: 20, account_deleted: 5, push_refused: 30 };

const windows = new Map<SecurityEvent, { start: number; count: number }>();

export function securityEvent(log: FastifyBaseLogger, event: SecurityEvent, detail: Record<string, string | number | undefined> = {}, now = Date.now()): void {
  log.info({ security: event, ...detail }, 'security event');
  let w = windows.get(event);
  if (!w || now - w.start >= WINDOW_MS) {
    w = { start: now, count: 0 };
    windows.set(event, w);
  }
  w.count++;
  // At the threshold and at every multiple of it after, so a flood keeps reporting its size.
  if (w.count % BURST_AT[event] === 0) log.warn({ security: 'burst', event, count: w.count, windowSec: WINDOW_MS / 1000 }, 'security burst');
}

/** For tests: forget the counts. */
export function resetSecurityWindows(): void {
  windows.clear();
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { initPlatform } from '../platform';
import { signOutOtherDevices, useAuth } from './auth';
import { KEYS, local } from './storage';

await initPlatform();

afterEach(() => vi.unstubAllGlobals());

const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

describe('signOutOtherDevices', () => {
  it('posts to logout-others with credentials and resolves to how many sessions ended', async () => {
    const fetchMock = reply(200, { signedOut: 3 });
    vi.stubGlobal('fetch', fetchMock);
    await expect(signOutOtherDevices()).resolves.toBe(3);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/auth\/logout-others$/);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
  });

  it('rejects with the server error when signed out or rate limited', async () => {
    vi.stubGlobal('fetch', reply(401, { error: 'unauthorized', message: 'Sign in first' }));
    await expect(signOutOtherDevices()).rejects.toMatchObject({ status: 401, message: 'Sign in first' });
    vi.stubGlobal('fetch', reply(429, { error: 'rate', message: 'Slow down' }));
    await expect(signOutOtherDevices()).rejects.toBeInstanceOf(ApiError);
  });
});

describe('logout', () => {
  it("ends this device's reminders on the server while still signed in, forgets the endpoint, then signs out", async () => {
    local.set(KEYS.webPushEndpoint, 'https://push.example.test/abc');
    const fetchMock = reply(200, { ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await useAuth.getState().logout();
    const calls = fetchMock.mock.calls.map((c) => {
      const [url, init] = c as unknown as [string, RequestInit];
      return [url.replace(/^.*\/api/, '/api'), init.body];
    });
    expect(calls).toEqual([
      ['/api/push/unsubscribe', JSON.stringify({ endpoint: 'https://push.example.test/abc' })],
      ['/api/auth/logout', undefined],
    ]);
    expect(local.get(KEYS.webPushEndpoint)).toBeNull();
  });
});

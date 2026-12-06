import { createHmac } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { safeEqual, sign, verify } from './lib/crypto';
import { env } from './env';

beforeAll(() => {
  env.SESSION_SECRET ??= Buffer.alloc(32, 7).toString('base64');
});

describe('client address', () => {
  it('rate-limits by the address the proxy saw, not by a left-most X-Forwarded-For the caller wrote', async () => {
    const app = await buildApp({ logger: false });
    // /api/assistant allows 12 a minute per address. Railway appends the real client address on the right.
    const post = (spoofed: string) =>
      app.inject({ method: 'POST', url: '/api/assistant', remoteAddress: '10.9.9.9', headers: { 'x-forwarded-for': `${spoofed}, 203.0.113.7` }, payload: {} });
    const codes: number[] = [];
    for (let i = 0; i < 14; i++) codes.push((await post(`198.51.100.${i}`)).statusCode);
    expect(codes.slice(0, 12).every((c) => c === 400)).toBe(true); // reached validation
    expect(codes.slice(12)).toEqual([429, 429]); // same real client, new fake address each time: still limited
    // A different real client is unaffected.
    const other = await app.inject({ method: 'POST', url: '/api/assistant', remoteAddress: '10.9.9.9', headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.8' }, payload: {} });
    expect(other.statusCode).toBe(400);
    await app.close();
  });

  it('rate-limits sign-in and account routes per address', async () => {
    const app = await buildApp({ logger: false });
    const hit = (method: 'POST' | 'PATCH' | 'DELETE', url: string) =>
      app.inject({ method, url, remoteAddress: '10.9.9.9', headers: { 'x-forwarded-for': '203.0.113.30' }, payload: {} });
    const apple: number[] = [];
    for (let i = 0; i < 12; i++) apple.push((await hit('POST', '/api/auth/apple')).statusCode);
    expect(apple.slice(0, 10).every((c) => c !== 429)).toBe(true);
    expect(apple.slice(10)).toEqual([429, 429]);
    const del: number[] = [];
    for (let i = 0; i < 11; i++) del.push((await hit('DELETE', '/api/me')).statusCode);
    expect(del.slice(0, 10).every((c) => c !== 429)).toBe(true);
    expect(del[10]).toBe(429);
    await app.close();
  });
});

describe('errors', () => {
  it('keeps the text of an unexpected failure out of the response, but not a deliberate message', async () => {
    const app = await buildApp({ logger: false });
    app.get('/boom', async () => {
      throw new Error('relation "users" does not exist');
    });
    app.get('/teapot', async () => {
      throw Object.assign(new Error('The assistant is busy.'), { statusCode: 503 });
    });
    const boom = await app.inject({ url: '/boom' });
    expect(boom.statusCode).toBe(500);
    expect(boom.body).not.toContain('relation');
    expect(boom.json().error).toBe('internal_error');
    expect((await app.inject({ url: '/teapot' })).json().message).toBe('The assistant is busy.');
    await app.close();
  });
});

describe('sign-in return path', () => {
  it('accepts a path on this site and refuses everything a browser could read as another host', async () => {
    const { RETURN_PATH } = await import('./routes/auth');
    for (const ok of ['/', '/today', '/train?x=1&y=2', '/a/b']) expect(RETURN_PATH.safeParse(ok).success, ok).toBe(true);
    for (const bad of ['//evil.com', '/\\evil.com', '/\\\\evil.com', '/\t/evil.com', '/\n/evil.com', 'https://evil.com', 'evil.com', '']) {
      expect(RETURN_PATH.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('signed tokens', () => {
  it('verifies its own, refuses forged, expired and malformed ones, and never throws', () => {
    const good = sign({ a: 1 }, 60);
    expect(verify<{ a: number }>(good)?.a).toBe(1);
    const [body, mac] = good.split('.');
    expect(verify(`${body}.${mac!.slice(0, -1)}${mac!.endsWith('A') ? 'B' : 'A'}`)).toBeUndefined(); // a different last character, always
    expect(verify(`${body}.short`)).toBeUndefined();
    expect(verify(sign({ a: 1 }, -1))).toBeUndefined();
    // Correctly signed, but not JSON: used to throw (a 500 instead of "expired").
    const junk = Buffer.from('not json').toString('base64url');
    expect(verify(`${junk}.${createHmac('sha256', Buffer.from(env.SESSION_SECRET!, 'base64')).update(junk).digest('base64url')}`)).toBeUndefined();
  });
  it('compares in constant time and handles different lengths', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

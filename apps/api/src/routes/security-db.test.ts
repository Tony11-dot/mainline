import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';

// Needs Postgres, like sync.test.ts: TEST_DATABASE_URL (CI provides one; locally `createdb mainline_test`).
const url = process.env.TEST_DATABASE_URL ?? (process.env.CI ? undefined : 'postgres://localhost:5432/mainline_test');
const run = url ? describe : describe.skip;

const E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
const E4_EPD = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -';
const D4 = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq d3 0 1';
const D4_EPD = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq -';

// The server's own lookup asks Lichess's cloud eval; no request leaves the test.
const cloudEval = vi.hoisted(() => vi.fn());
vi.mock('../lib/lichess', async (orig) => ({ ...(await orig<typeof import('../lib/lichess')>()), lichessJson: cloudEval }));

// Spy on the real function: the events must be raised, and still logged.
const securityEvents = vi.hoisted(() => vi.fn());
vi.mock('../lib/securityLog', async (orig) => {
  const real = await orig<typeof import('../lib/securityLog')>();
  return { ...real, securityEvent: (...args: Parameters<typeof real.securityEvent>) => (securityEvents(...args.slice(1)), real.securityEvent(...args)) };
});

run('sessions and shared evals', () => {
  let app: FastifyInstance;
  let userId = '';
  const db = async () => (await import('../db/client')).getDb()!;
  const auth = (t: string) => ({ authorization: `Bearer ${t}` });
  const me = async (t: string) => (await app.inject({ url: '/api/me', headers: auth(t) })).json().me;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.TOKEN_ENC_KEY ??= Buffer.alloc(32, 1).toString('base64');
    process.env.SESSION_SECRET ??= Buffer.alloc(32, 2).toString('base64');
    const { runMigrations } = await import('../db/migrate');
    const { schema } = await import('../db/client');
    const { buildApp } = await import('../app');
    await runMigrations();
    const [u] = await (await db()).insert(schema.users).values({ lichessUsername: `t_${randomUUID()}` }).returning();
    userId = u!.id;
    app = await buildApp({ logger: false });
  });
  afterAll(async () => {
    const { schema, closeDb } = await import('../db/client');
    const { eq } = await import('drizzle-orm');
    await (await db()).delete(schema.engineEvals).where(eq(schema.engineEvals.epd, E4_EPD));
    await (await db()).delete(schema.engineEvals).where(eq(schema.engineEvals.epd, D4_EPD));
    await (await db()).delete(schema.users).where(eq(schema.users.id, userId));
    await app?.close();
    await closeDb();
  });

  describe('session expiry', () => {
    it('refuses a session idle for more than 90 days, accepts one idle for 89, and clears the old one up', async () => {
      const { createSession, pruneIdleSessions } = await import('../lib/session');
      const { sha256 } = await import('../lib/crypto');
      const { schema } = await import('../db/client');
      const { eq } = await import('drizzle-orm');
      const stale = await createSession(userId);
      const recent = await createSession(userId);
      const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
      await (await db()).update(schema.sessions).set({ lastSeenAt: ago(91) }).where(eq(schema.sessions.idHash, sha256(stale)));
      await (await db()).update(schema.sessions).set({ lastSeenAt: ago(89) }).where(eq(schema.sessions.idHash, sha256(recent)));
      expect(await me(stale)).toBeNull();
      expect(await me(recent)).toMatchObject({ id: userId });
      expect(await pruneIdleSessions()).toBeGreaterThanOrEqual(1);
      const left = await (await db()).select().from(schema.sessions).where(eq(schema.sessions.idHash, sha256(stale)));
      expect(left).toHaveLength(0);
      expect(await me(recent)).toMatchObject({ id: userId });
    });
  });

  describe('sign out other devices', () => {
    it('ends every other session of the account and keeps the one asking', async () => {
      const { createSession } = await import('../lib/session');
      const { schema } = await import('../db/client');
      const mine = await createSession(userId);
      const phone = await createSession(userId);
      const [stranger] = await (await db()).insert(schema.users).values({ lichessUsername: `t_${randomUUID()}` }).returning();
      const theirs = await createSession(stranger!.id);
      const res = await app.inject({ method: 'POST', url: '/api/auth/logout-others', headers: auth(mine) });
      expect(res.statusCode).toBe(200);
      expect(res.json().signedOut).toBeGreaterThanOrEqual(1);
      expect(await me(mine)).toMatchObject({ id: userId });
      expect(await me(phone)).toBeNull();
      expect(await me(theirs)).toMatchObject({ id: stranger!.id }); // another account is untouched
      expect((await app.inject({ method: 'POST', url: '/api/auth/logout-others' })).statusCode).toBe(401);
      expect(securityEvents).toHaveBeenCalledWith('sign_out_others', { userId, sessions: res.json().signedOut });
      const { eq } = await import('drizzle-orm');
      await (await db()).delete(schema.users).where(eq(schema.users.id, stranger!.id));
    });
  });

  describe('account deletion', () => {
    it('deletes the account, ends its session and raises a security event', async () => {
      const { createSession } = await import('../lib/session');
      const { schema } = await import('../db/client');
      const { eq } = await import('drizzle-orm');
      const [gone] = await (await db()).insert(schema.users).values({ lichessUsername: `t_${randomUUID()}` }).returning();
      const token = await createSession(gone!.id);
      const res = await app.inject({ method: 'DELETE', url: '/api/me', headers: auth(token) });
      expect(res.json()).toEqual({ deleted: true });
      expect(await me(token)).toBeNull();
      expect(await (await db()).select().from(schema.users).where(eq(schema.users.id, gone!.id))).toHaveLength(0);
      expect(securityEvents).toHaveBeenCalledWith('account_deleted', { userId: gone!.id });
    });
  });

  describe('submitted evals', () => {
    const submit = (t: string | undefined, depth: number, cp = 10, moves = ['c7c5']) =>
      app.inject({ method: 'POST', url: '/api/eval', headers: t ? auth(t) : {}, payload: { fen: E4, depth, lines: [{ moves, cp }] } });
    const stored = async () => {
      const { schema } = await import('../db/client');
      const { eq } = await import('drizzle-orm');
      return (await (await db()).select().from(schema.engineEvals).where(eq(schema.engineEvals.epd, E4_EPD)))[0];
    };
    const clear = async () => {
      const { schema } = await import('../db/client');
      const { eq } = await import('drizzle-orm');
      await (await db()).delete(schema.engineEvals).where(eq(schema.engineEvals.epd, E4_EPD));
    };

    it('needs a signed-in user, refuses depths a browser engine cannot reach and illegal moves', async () => {
      const { createSession } = await import('../lib/session');
      const t = await createSession(userId);
      await clear();
      expect((await submit(undefined, 20)).statusCode).toBe(401);
      expect((await submit(t, 60)).statusCode).toBe(400);
      expect((await submit(t, 20, 10, ['e2e4'])).statusCode).toBe(400);
      expect(await stored()).toBeUndefined();
      expect((await submit(t, 20)).json().result).toBe('stored');
    });

    it('deepens an earlier local eval but never replaces a cloud one', async () => {
      const { createSession } = await import('../lib/session');
      const { schema } = await import('../db/client');
      const t = await createSession(userId);
      await clear();
      expect((await submit(t, 20, 10)).json().result).toBe('stored');
      expect((await submit(t, 18, 99)).json().result).toBe('ignored'); // shallower
      expect((await submit(t, 24, 15)).json().result).toBe('stored');
      expect((await stored())?.depth).toBe(24);
      // The server's own (cloud) eval, at a depth lower than what a client could send.
      await clear();
      await (await db()).insert(schema.engineEvals).values({ epd: E4_EPD, depth: 20, multipvJson: [{ moves: ['e7e5'], cp: 5 }], source: 'cloud' });
      expect((await submit(t, 24, 500)).json().result).toBe('ignored');
      expect(await stored()).toMatchObject({ source: 'cloud', depth: 20 });
      // A remembered cloud miss (depth 0) is a gap, and may be filled.
      await clear();
      await (await db()).insert(schema.engineEvals).values({ epd: E4_EPD, depth: 0, multipvJson: [], source: 'cloud' });
      expect((await submit(t, 20)).json().result).toBe('stored');
      expect(await stored()).toMatchObject({ source: 'local', depth: 20 });
    });

    it("replaces a local eval with the server's own cloud lookup, whatever the local depth", async () => {
      const { schema } = await import('../db/client');
      const { eq } = await import('drizzle-orm');
      const { getEval } = await import('../services/evals');
      const row = async () => (await (await db()).select().from(schema.engineEvals).where(eq(schema.engineEvals.epd, D4_EPD)))[0];
      // A local eval at the deepest a client can send (24), then a shallower cloud answer (depth 18): the cloud one wins.
      await (await db()).delete(schema.engineEvals).where(eq(schema.engineEvals.epd, D4_EPD));
      await (await db()).insert(schema.engineEvals).values({ epd: D4_EPD, depth: 24, multipvJson: [{ moves: ['d7d5'], cp: 999 }], source: 'local' });
      cloudEval.mockResolvedValueOnce({ fen: D4, knodes: 1, depth: 18, pvs: [{ moves: 'g8f6', cp: 20 }] });
      const got = await getEval(D4, 1);
      expect(cloudEval).toHaveBeenCalledTimes(1);
      expect(got).toMatchObject({ source: 'cloud', depth: 18 });
      expect(await row()).toMatchObject({ source: 'cloud', depth: 18, multipvJson: [{ moves: ['g8f6'], cp: 20 }] });
    });
  });
});

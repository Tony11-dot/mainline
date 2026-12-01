import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';

// Needs Postgres, like security-db.test.ts: TEST_DATABASE_URL (CI provides one; locally `createdb mainline_test`).
const url = process.env.TEST_DATABASE_URL ?? (process.env.CI ? undefined : 'postgres://localhost:5432/mainline_test');
const run = url ? describe : describe.skip;

run('push subscriptions belong to the signed-in user', () => {
  let app: FastifyInstance;
  const users: string[] = [];
  const tokens: string[] = [];
  const endpoints: string[] = [];
  const keys = { p256dh: 'p'.repeat(20), auth: 'a'.repeat(10) };
  const db = async () => (await import('../db/client')).getDb()!;
  const as = (i: number) => ({ authorization: `Bearer ${tokens[i]}` });
  const endpoint = () => {
    const e = `https://push.example.test/${randomUUID()}`;
    endpoints.push(e);
    return e;
  };
  const subscribe = (e: string, headers = {}) => app.inject({ method: 'POST', url: '/api/push/subscribe', headers, payload: { subscription: { endpoint: e, keys } } });
  const state = (e: string, streak: number, headers = {}) => app.inject({ method: 'POST', url: '/api/push/state', headers, payload: { endpoint: e, streak } });
  const unsubscribe = (e: string, headers = {}) => app.inject({ method: 'POST', url: '/api/push/unsubscribe', headers, payload: { endpoint: e } });
  const row = async (e: string) => {
    const { schema } = await import('../db/client');
    const { eq } = await import('drizzle-orm');
    return (await (await db()).select().from(schema.pushSubs).where(eq(schema.pushSubs.endpoint, e)))[0];
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.TOKEN_ENC_KEY ??= Buffer.alloc(32, 1).toString('base64');
    process.env.SESSION_SECRET ??= Buffer.alloc(32, 2).toString('base64');
    const { runMigrations } = await import('../db/migrate');
    const { schema } = await import('../db/client');
    const { createSession } = await import('../lib/session');
    const { buildApp } = await import('../app');
    await runMigrations();
    for (let i = 0; i < 2; i++) {
      const [u] = await (await db()).insert(schema.users).values({ lichessUsername: `push_${randomUUID()}` }).returning();
      users.push(u!.id);
      tokens.push(await createSession(u!.id));
    }
    app = await buildApp({ logger: false });
  });
  afterAll(async () => {
    const { schema, closeDb } = await import('../db/client');
    const { inArray } = await import('drizzle-orm');
    await (await db()).delete(schema.pushSubs).where(inArray(schema.pushSubs.endpoint, endpoints));
    await (await db()).delete(schema.users).where(inArray(schema.users.id, users));
    await app?.close();
    await closeDb();
  });

  it('stores the subscription under the signed-in user', async () => {
    const e = endpoint();
    expect((await subscribe(e, as(0))).statusCode).toBe(200);
    expect((await row(e))?.userId).toBe(users[0]);
  });

  it("refuses another account's or a guest's attempt to take over, change or delete an owned subscription", async () => {
    const e = endpoint();
    await subscribe(e, as(0));
    expect((await subscribe(e, as(1))).statusCode).toBe(403);
    expect((await subscribe(e)).statusCode).toBe(403);
    expect((await state(e, 9, as(1))).json()).toEqual({ ok: false });
    expect((await state(e, 9)).json()).toEqual({ ok: false });
    await unsubscribe(e, as(1));
    await unsubscribe(e);
    expect(await row(e)).toMatchObject({ userId: users[0], streak: 0 });
  });

  it('lets the owner update and remove it', async () => {
    const e = endpoint();
    await subscribe(e, as(0));
    expect((await state(e, 5, as(0))).json()).toEqual({ ok: true });
    expect((await row(e))?.streak).toBe(5);
    await unsubscribe(e, as(0));
    expect(await row(e)).toBeUndefined();
  });

  it("keeps a guest's subscription working for guests, and the first signed-in user to touch it claims it", async () => {
    const e = endpoint();
    expect((await subscribe(e)).statusCode).toBe(200);
    expect((await state(e, 3)).json()).toEqual({ ok: true });
    expect((await row(e))?.userId).toBeNull();
    expect((await state(e, 4, as(1))).json()).toEqual({ ok: true });
    expect((await row(e))?.userId).toBe(users[1]);
  });
});

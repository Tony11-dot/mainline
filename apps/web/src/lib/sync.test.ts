import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initPlatform } from '../platform';
import { kvGet, kvSet } from './idb';
import { useAuth } from './auth';
import { syncNow } from './sync';

await initPlatform();

afterEach(() => vi.unstubAllGlobals());

const me = (id: string) => ({ id, lichessUsername: null, rating: 1500, ratingSpeed: 'blitz', chesscomUsername: null }) as never;
const serve = () =>
  vi.fn(async () => new Response(JSON.stringify({ cursor: 'c-new', pull: { folders: [], repertoires: [], moves: [], cards: [], reviews: [] } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
const sentCursor = (f: ReturnType<typeof serve>) => JSON.parse(((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).cursor;

describe('sync cursor', () => {
  it("is kept for the account it belongs to and dropped when someone else signs in on this device", async () => {
    await kvSet('sync.cursor', 'c-old');
    await kvSet('sync.user', 'user-a');

    useAuth.setState({ me: me('user-a') });
    const same = serve();
    vi.stubGlobal('fetch', same);
    await syncNow();
    expect(sentCursor(same)).toBe('c-old');

    await kvSet('sync.cursor', 'c-a');
    useAuth.setState({ me: me('user-b') });
    const other = serve();
    vi.stubGlobal('fetch', other);
    await syncNow();
    expect(sentCursor(other)).toBeNull();
    expect(await kvGet('sync.user')).toBe('user-b');
  });
});

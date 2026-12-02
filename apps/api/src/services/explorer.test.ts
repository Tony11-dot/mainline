import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getExplorer, GUEST_UNCACHED_MAX, _resetExplorerCaches } = await import('./explorer');
const { _resetLichessLimits } = await import('../lib/lichess');

const POS = [
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
  'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq d3 0 1',
  'rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b KQkq c3 0 1',
  'rnbqkbnr/pppppppp/8/8/1P6/8/P1PPPPPP/RNBQKBNR b KQkq b3 0 1',
];
const body = () => Response.json({ white: 1, draws: 1, black: 1, moves: [] });

beforeEach(() => {
  _resetExplorerCaches();
  _resetLichessLimits();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('explorer server cache', () => {
  it('misses once, then serves the same query from cache without touching Lichess', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => body());
    const q = { source: 'lichess' as const, fen: POS[0]!, ratings: [1800, 1600], speeds: ['blitz'] };
    const a = await getExplorer(q, 'tok');
    const b = await getExplorer({ ...q, ratings: [1600, 1800] }, 'tok');
    expect(a.total).toBe(3);
    expect(b.total).toBe(3);
    expect(spy).toHaveBeenCalledTimes(1);
    await getExplorer({ ...q, speeds: ['rapid'] }, 'tok');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('collapses concurrent identical requests into one upstream call', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return body();
    });
    const q = { source: 'masters' as const, fen: POS[1]! };
    const all = await Promise.all([getExplorer(q, 'tok'), getExplorer(q, 'tok', '1.1.1.1'), getExplorer(q, 'tok', '2.2.2.2')]);
    expect(all.every((d) => d.total === 3)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('refetches after the 24 h TTL expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => body());
    const q = { source: 'masters' as const, fen: POS[2]! };
    await getExplorer(q, 'tok');
    vi.setSystemTime(Date.now() + 23 * 3600_000);
    await getExplorer(q, 'tok');
    expect(spy).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 2 * 3600_000);
    await getExplorer(q, 'tok');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('limits a guest IP on uncached lookups only, with a try-again-shortly 429', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => body());
    // Distinct queries: the speeds list makes each one a cache miss.
    const miss = (i: number, ip?: string) => getExplorer({ source: 'lichess', fen: POS[3]!, speeds: [`s${i}`] }, 'tok', ip);
    for (let i = 0; i < GUEST_UNCACHED_MAX; i++) await miss(i, '9.9.9.9');
    await expect(miss(999, '9.9.9.9')).rejects.toMatchObject({ statusCode: 429, retryAfterSec: expect.any(Number) });
    await miss(0, '9.9.9.9'); // cached: still free
    await miss(1000, '8.8.8.8'); // another guest
    await miss(1001); // signed-in (no guest ip)
    expect(spy).toHaveBeenCalledTimes(GUEST_UNCACHED_MAX + 2);
  });
});

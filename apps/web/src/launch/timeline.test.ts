import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CALM_TOTAL_MS, FRAME_MS, LAUNCH_DURATION_MS, LAUNCH_OFFSET, calmOpacity, cubicBezier, jitterEase, launchPose } from './timeline';
import { GROUP, LETTERS, MARK, SOURCE } from './scene';
import { BUILD_PIECES } from './build';

// The Jitter export is the source of truth: evaluate it the way Lottie does and compare.
type Kf = { t: number; s?: number[]; h?: number; i?: { x: number | number[]; y: number | number[] }; o?: { x: number | number[]; y: number | number[] } };
type Prop = { a?: number; k: number[] | Kf[] };
const doc = JSON.parse(readFileSync(resolve(process.cwd(), '../../brand/launch-animation.source.json'), 'utf8')) as {
  fr: number;
  op: number;
  w: number;
  layers: { ind: number; parent?: number; ks: { p?: Prop; s?: Prop; o?: Prop } }[];
};

/** A keyframed value at frame f (dimension `dim`), as lottie-web evaluates it. */
function lottie(prop: Prop, f: number, dim = 0): number {
  if (!prop.a) return (prop.k as number[])[dim]!;
  const ks = prop.k as Kf[];
  const first = ks[0]!;
  if (f <= first.t) return first.s![dim]!;
  for (let n = 0; n < ks.length - 1; n++) {
    const a = ks[n]!, b = ks[n + 1]!;
    if (f >= b.t) continue;
    if (a.h) return a.s![dim]!;
    const pick = (v: number | number[], d: number) => (Array.isArray(v) ? v[d] ?? v[0]! : v);
    const e = cubicBezier(pick(a.o!.x, dim), pick(a.o!.y, dim), pick(a.i!.x, dim), pick(a.i!.y, dim));
    const p = e((f - a.t) / (b.t - a.t));
    return a.s![dim]! + (b.s![dim]! - a.s![dim]!) * p;
  }
  return ks[ks.length - 1]!.s![dim]!;
}
const layer = (ind: number) => doc.layers.find((l) => l.ind === ind)!;
const letterLayers = doc.layers.filter((l) => l.parent === 20).sort((a, b) => lottie(a.ks.p!, 156) - lottie(b.ks.p!, 156));

describe('launch timeline vs the Jitter export', () => {
  it('uses the export frame rate and length', () => {
    expect(SOURCE.fps).toBe(doc.fr);
    expect(SOURCE.frames).toBe(doc.op);
    expect(LAUNCH_DURATION_MS).toBeCloseTo(2600, 5);
  });

  it('matches every animated value at many instants', () => {
    const { dx, dy } = LAUNCH_OFFSET;
    for (let ms = 0; ms <= LAUNCH_DURATION_MS + 100; ms += 7) {
      const f = Math.min(ms / FRAME_MS, 156);
      const pose = launchPose(ms);
      expect(pose.mark.x).toBeCloseTo(lottie(layer(12).ks.p!, f, 0) + dx, 3);
      expect(pose.mark.y).toBeCloseTo(lottie(layer(12).ks.p!, f, 1) + dy, 3);
      expect(pose.group.x).toBeCloseTo(lottie(layer(18).ks.p!, f, 0) + dx, 3);
      expect(pose.group.y).toBeCloseTo(lottie(layer(18).ks.p!, f, 1) + lottie(layer(19).ks.p!, f, 1) + dy, 3);
      letterLayers.forEach((l, i) => {
        expect(pose.letters[i]!.x).toBeCloseTo(lottie(l.ks.p!, f), 3);
        expect(pose.letters[i]!.opacity).toBeCloseTo(lottie(l.ks.o!, f) / 100, 3);
      });
    }
  });

  it('has the MainLine cascade: eight letters, starting at M and moving outward', () => {
    expect(LETTERS).toHaveLength(8);
    expect(GROUP.x1).toBeLessThan(GROUP.x0);
    const starts = LETTERS.map((l) => l.ox);
    expect(starts.slice(0, 5)).toEqual([...starts.slice(0, 5)].sort((a, b) => a - b));
    expect(MARK.glide.t0).toBeGreaterThanOrEqual(Math.max(...BUILD_PIECES.map((b) => b.t1)));
    expect(MARK.size).toBe(160);
  });

  it('starts with only the background and ends on the finished, fully opaque lockup', () => {
    const first = launchPose(0);
    expect(first.mark.scale).toBeCloseTo(0.94, 6);
    expect(first.build.every((p) => p === 0)).toBe(true);
    expect(first.letters.every((l) => l.opacity === 0)).toBe(true);
    const last = launchPose(LAUNCH_DURATION_MS);
    expect(last.mark.scale).toBe(1);
    expect(last.build.every((p) => p === 1)).toBe(true);
    expect(last.letters.every((l) => l.opacity === 1)).toBe(true);
    expect(launchPose(LAUNCH_DURATION_MS + 5000)).toEqual(last);
    expect(launchPose(-50)).toEqual(first);
  });

  it('centres the finished lockup on the canvas (knight + letters, by path extents)', () => {
    const last = launchPose(LAUNCH_DURATION_MS);
    // Horizontal extent from the first letter's and last letter's path numbers; knight from its box.
    const xsOf = (d: string) => [...d.matchAll(/(-?\d+\.?\d*),(-?\d+\.?\d*)/g)].map((m) => Number(m[1]));
    const lastLetter = LETTERS[7]!;
    const right = last.group.x + last.letters[7]!.x + Math.max(...xsOf(lastLetter.d));
    const left = last.mark.x - MARK.size / 2;
    // The 480px knight box has transparent margins; the artwork's own left edge is its traced extent.
    const knightLeftInBox = Math.min(...MARK.layers.flatMap((l) => xsOf(l.d)));
    const artLeft = left + (knightLeftInBox / MARK.box) * MARK.size;
    expect((artLeft + right) / 2).toBeGreaterThan(640 - 8);
    expect((artLeft + right) / 2).toBeLessThan(640 + 8);
  });
});

describe('the knight builds itself', () => {
  it('draws its strokes one after another, each starting before the previous one ends, all done before the glide', () => {
    expect(BUILD_PIECES.length).toBeGreaterThanOrEqual(5);
    const starts = BUILD_PIECES.map((b) => b.t0);
    expect(new Set(starts).size).toBe(starts.length);
    for (const b of BUILD_PIECES) expect(b.t1).toBeGreaterThan(b.t0);
    const mid = launchPose(30 * FRAME_MS).build;
    expect(mid.some((p) => p === 0)).toBe(true);
    expect(mid.some((p) => p > 0 && p < 1)).toBe(true);
    // Nothing of the knight shows before its first stroke starts.
    expect(launchPose(3 * FRAME_MS).build.every((p) => p === 0)).toBe(true);
  });
  it('keeps every centre line inside the knight box', () => {
    for (const b of BUILD_PIECES) {
      for (const m of b.d.matchAll(/(-?\d+\.?\d*),(-?\d+\.?\d*)/g)) {
        expect(Number(m[1])).toBeGreaterThan(0);
        expect(Number(m[1])).toBeLessThan(MARK.box);
        expect(Number(m[2])).toBeGreaterThan(0);
        expect(Number(m[2])).toBeLessThan(MARK.box);
      }
    }
  });
});

describe('easing and calm fade', () => {
  it('matches the CSS ease curve at known points', () => {
    expect(jitterEase(0)).toBe(0);
    expect(jitterEase(1)).toBe(1);
    expect(jitterEase(0.5)).toBeCloseTo(0.8024, 3);
    const lin = cubicBezier(1 / 3, 1 / 3, 2 / 3, 2 / 3);
    expect(lin(0.37)).toBeCloseTo(0.37, 4);
  });
  it('is monotone', () => {
    let prev = -1;
    for (let t = 0; t <= 1; t += 0.01) {
      const v = jitterEase(t);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
  it('reduced motion fades in and is done well before the safety timer', () => {
    expect(calmOpacity(0)).toBe(0);
    expect(calmOpacity(10_000)).toBe(1);
    expect(CALM_TOTAL_MS).toBeLessThan(1800);
  });
});

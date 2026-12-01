/**
 * The launch animation as a pure function of time. Every number comes from the Jitter export
 * (`scene.ts`, generated from brand/launch-animation.source.json), so the choreography stays the
 * designer's: the knight draws itself in place, stroke by stroke, then glides left, and the letters of MainLine cascade in from
 * the knight outward, each sliding into place while it fades up. Nothing here touches the DOM —
 * `LaunchArt.tsx` samples it every frame, and the tests read the export itself and compare.
 */
import { EASE, GROUP, LETTERS, MARK, SOURCE } from './scene';
import { BUILD_PIECES } from './build';

/**
 * The export's artwork is not centred on its canvas: its finished lockup (knight + wordmark) sits this
 * far from the middle, measured on the final frame by harness/measure-launch.spec.ts (the old Lottie
 * build applied the same shift to its root layers). Re-measure after a new export.
 */
export const LAUNCH_OFFSET = { dx: 37.5, dy: -5.5 } as const;

export const FRAME_MS = 1000 / SOURCE.fps;
export const LAUNCH_DURATION_MS = SOURCE.frames * FRAME_MS;
export const CANVAS = { w: SOURCE.w, h: SOURCE.h } as const;

/** cubic-bezier(x1, y1, x2, y2) as a function of progress (what CSS and Lottie both evaluate). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sy = (u: number) => ((ay * u + by) * u + cy) * u;
  const dx = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let u = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(u) - x;
      if (Math.abs(e) < 1e-7) return sy(u);
      const d = dx(u);
      if (Math.abs(d) < 1e-6) break;
      u -= e / d;
    }
    let lo = 0, hi = 1;
    u = x;
    for (let i = 0; i < 40; i++) {
      const e = sx(u);
      if (Math.abs(e - x) < 1e-7) break;
      if (e < x) lo = u;
      else hi = u;
      u = (lo + hi) / 2;
    }
    return sy(u);
  };
}

export const jitterEase = cubicBezier(EASE[0], EASE[1], EASE[2], EASE[3]);

/** The knight builds itself between these frames; the glide starts right after. */
const BUILD_START = Math.min(...BUILD_PIECES.map((b) => b.t0));
const BUILD_END = Math.max(...BUILD_PIECES.map((b) => b.t1));

const frames = (ms: number) => ms / FRAME_MS;
const progress = (f: number, t0: number, t1: number) => Math.min(1, Math.max(0, (f - t0) / (t1 - t0)));
const between = (a: number, b: number, p: number) => a + (b - a) * p;

export interface LaunchPose {
  /** The knight's centre in canvas units, and its scale (a slight settle, 0.94 to 1). */
  mark: { x: number; y: number; scale: number };
  /** How much of each stroke of the knight has been drawn (0 to 1), in `BUILD_PIECES` order. */
  build: number[];
  /** Where the letters' group sits (letters add their own x). */
  group: { x: number; y: number };
  /** Each letter, left to right: horizontal offset inside the group, and opacity 0 to 1. */
  letters: { x: number; opacity: number }[];
}

/** The scene `ms` milliseconds into the launch (clamped: before 0 it is the first frame, after the end the last). */
export function launchPose(ms: number): LaunchPose {
  const f = frames(ms);
  const { dx, dy } = LAUNCH_OFFSET;
  const glide = jitterEase(progress(f, MARK.glide.t0, MARK.glide.t1));
  const groupGlide = jitterEase(progress(f, GROUP.t0, GROUP.t1));
  return {
    mark: {
      x: between(MARK.glide.x0, MARK.glide.x1, glide) + dx,
      y: MARK.y + dy,
      // The knight is drawn, not scaled up: it only settles a little as the last strokes land.
      scale: between(0.94, 1, jitterEase(progress(f, BUILD_START, BUILD_END))),
    },
    build: BUILD_PIECES.map((b) => jitterEase(progress(f, b.t0, b.t1))),
    group: { x: between(GROUP.x0, GROUP.x1, groupGlide) + dx, y: GROUP.y + dy },
    letters: LETTERS.map((l) => ({
      x: between(l.x0, l.x1, jitterEase(progress(f, l.tx, l.tx1))),
      opacity: progress(f, l.ox, l.ox1),
    })),
  };
}

/** Reduced motion: no movement, the finished lockup eases in and holds (a calm fade). */
export const CALM_FADE_MS = 360;
export const CALM_TOTAL_MS = 900;
export const calmOpacity = (ms: number) => jitterEase(progress(ms, 0, CALM_FADE_MS));

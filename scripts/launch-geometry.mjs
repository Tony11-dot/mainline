// Builds apps/web/src/launch/scene.ts — the launch animation's choreography and artwork — from the
// Jitter export (brand/launch-animation.source.json), which stays the source of truth:
//   node scripts/launch-geometry.mjs
// The letters are the export's own vector outlines; the knight is a raster in the export, so it is
// traced here (marching squares on its alpha channel, two levels for its fading tail).
// Re-run after a new export, then re-measure LAUNCH_OFFSET (see scene.ts) with the harness spec.
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const root = new URL('../', import.meta.url).pathname;
const doc = JSON.parse(readFileSync(`${root}brand/launch-animation.source.json`, 'utf8'));
const assets = new Map(doc.assets.map((a) => [a.id, a]));
const r4 = (n) => Math.round(n * 1e4) / 1e4;
const r2 = (n) => Math.round(n * 100) / 100;
const fail = (m) => { throw new Error(`launch-geometry: ${m}`); };

// --- Keyframes -----------------------------------------------------------------------------------
const EASE = [0.25, 0.1, 0.25, 1];
/** Reads a two-keyframe animated property {t0, t1, from, to}; checks it is eased with EASE (or linear). */
function segment(prop, dim) {
  if (!prop?.a) return { still: prop?.k };
  const kfs = prop.k.filter((k) => !k.h || k.s !== undefined);
  // The animated span is the pair of keyframes whose value changes.
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i], b = kfs[i + 1];
    if (a.h) continue;
    const num = (v) => (Array.isArray(v) ? v[dim] : v);
    if (num(a.s) === num(b.s)) continue;
    const pick = (v) => (Array.isArray(v) ? v[dim] ?? v[0] : v);
    const bez = [pick(a.o.x), pick(a.o.y), pick(a.i.x), pick(a.i.y)];
    return { t0: a.t, t1: b.t, from: num(a.s), to: num(b.s), bez };
  }
  fail('no animated span');
}
const sameBez = (b, c) => b.every((v, i) => Math.abs(v - c[i]) < 1e-9);

// --- Layers --------------------------------------------------------------------------------------
const L = (ind) => doc.layers.find((l) => l.ind === ind) ?? fail(`layer ${ind}`);
const gx = segment(L(18).ks.p, 0); // the group the letters hang off (x glides, y static)
const group = { y: L(18).ks.p.k[0].s[1] + L(19).ks.p.k[1], t0: gx.t0, t1: gx.t1, x0: gx.from, x1: gx.to };
if (!sameBez(gx.bez, EASE)) fail('group ease');

const markPos = segment(L(12).ks.p, 0);
const markScale = segment(L(12).ks.s, 0);
if (![markPos, markScale].every((s) => sameBez(s.bez, EASE))) fail('mark ease');
const markY = L(12).ks.p.k[0].s[1];

const letters = doc.layers
  .filter((l) => l.parent === 20)
  .map((l) => {
    const asset = assets.get(l.refId);
    const a = l.ks.a.k;
    let d = '';
    for (const inner of asset.layers.filter((x) => x.shapes)) {
      const nul = asset.layers.find((n) => n.ind === inner.parent);
      const [nx, ny] = nul?.ks?.p?.k ?? [0, 0];
      for (const sh of inner.shapes.filter((s) => s.ty === 'sh')) {
        const { v, i, o } = sh.ks.k;
        const P = (j) => [v[j][0] + nx - a[0], v[j][1] + ny - a[1]];
        d += `M${P(0).map(r2)}`;
        for (let j = 1; j <= v.length; j++) {
          const k = j % v.length, q = P(j - 1), n = P(k);
          d += `C${r2(q[0] + o[j - 1][0])},${r2(q[1] + o[j - 1][1])} ${r2(n[0] + i[k][0])},${r2(n[1] + i[k][1])} ${r2(n[0])},${r2(n[1])}`;
        }
        d += 'Z';
      }
    }
    const x = segment(l.ks.p, 0), o = segment(l.ks.o, 0);
    if (!sameBez(x.bez, EASE)) fail('letter ease');
    if (o.from !== 0 || o.to !== 100) fail('letter opacity');
    return { d, x0: x.from, x1: x.to, tx: x.t0, tx1: x.t1, ox: o.t0, ox1: o.t1 };
  })
  .sort((p, q) => p.x1 - q.x1); // left to right

// --- The knight, traced --------------------------------------------------------------------------
const png = Buffer.from(assets.get('0').p.split(',')[1], 'base64');
const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
const A = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : data[y * W + x] / 255);

function contours(t) {
  // Segments between interpolated crossings on cell edges; edges are keyed so loops can be chained.
  const segs = new Map(); // key -> [{key,pt}]
  const add = (k1, p1, k2, p2) => {
    for (const [k, p, ok, op] of [[k1, p1, k2, p2], [k2, p2, k1, p1]]) {
      if (!segs.has(k)) segs.set(k, { p, n: [] });
      segs.get(k).n.push(ok);
      if (!segs.has(ok)) segs.set(ok, { p: op, n: [] });
    }
  };
  const lerp = (a, b) => (t - a) / (b - a);
  for (let y = -1; y < H; y++)
    for (let x = -1; x < W; x++) {
      const v = [A(x, y), A(x + 1, y), A(x + 1, y + 1), A(x, y + 1)];
      const code = v.reduce((c, q, i) => c | ((q >= t ? 1 : 0) << i), 0);
      if (code === 0 || code === 15) continue;
      // edge crossings: top, right, bottom, left
      const E = [
        () => ({ k: `h${x},${y}`, p: [x + lerp(v[0], v[1]), y] }),
        () => ({ k: `v${x + 1},${y}`, p: [x + 1, y + lerp(v[1], v[2])] }),
        () => ({ k: `h${x},${y + 1}`, p: [x + lerp(v[3], v[2]), y + 1] }),
        () => ({ k: `v${x},${y}`, p: [x, y + lerp(v[0], v[3])] }),
      ];
      const pairs = {
        1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[0, 2]], 11: [[1, 2]], 12: [[1, 3]], 13: [[0, 1]], 14: [[3, 0]],
        5: [[3, 0], [1, 2]], 10: [[0, 1], [2, 3]],
      }[code];
      for (const [a, b] of pairs) {
        const ea = E[a](), eb = E[b]();
        add(ea.k, ea.p, eb.k, eb.p);
      }
    }
  const seen = new Set(), loops = [];
  for (const [k0] of segs) {
    if (seen.has(k0)) continue;
    const loop = [];
    let k = k0, prev = null;
    while (!seen.has(k)) {
      seen.add(k);
      loop.push(segs.get(k).p);
      const next = segs.get(k).n.find((n) => n !== prev && !seen.has(n)) ?? segs.get(k).n.find((n) => n !== prev);
      if (!next) break;
      prev = k;
      k = next;
    }
    if (loop.length > 6) loops.push(loop);
  }
  return loops;
}
function simplify(loop, eps) {
  // Douglas-Peucker on a closed loop: split it in two halves and simplify each.
  const dist = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  const dp = (pts, s, e) => {
    let m = 0, idx = -1;
    for (let i = s + 1; i < e; i++) { const d = dist(pts[i], pts[s], pts[e]); if (d > m) { m = d; idx = i; } }
    return m > eps ? [...dp(pts, s, idx).slice(0, -1), ...dp(pts, idx, e)] : [pts[s], pts[e]];
  };
  const h = Math.floor(loop.length / 2);
  const halves = [loop.slice(0, h + 1), [...loop.slice(h), loop[0]]];
  return halves.flatMap((pts) => dp(pts, 0, pts.length - 1).slice(0, -1));
}
const relax = (pts, n) => {
  for (let k = 0; k < n; k++) pts = pts.map((p, i) => { const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]; });
  return pts;
};
/** Closed Catmull-Rom spline through the points, as cubic Béziers. */
const spline = (pts) => {
  const n = pts.length;
  let d = `M${r2(pts[0][0])},${r2(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    d += `C${r2(p1[0] + (p2[0] - p0[0]) / 6)},${r2(p1[1] + (p2[1] - p0[1]) / 6)} ${r2(p2[0] - (p3[0] - p1[0]) / 6)},${r2(p2[1] - (p3[1] - p1[1]) / 6)} ${r2(p2[0])},${r2(p2[1])}`;
  }
  return d + 'Z';
};
const pathOf = (loops) =>
  loops
    .map((l) => simplify(relax(l, 4), 0.28))
    .filter((l) => l.length > 3)
    .map(spline)
    .join('');
// Stacked, the two layers read as the PNG's alpha: soft halo and solid body.
const knight = [
  { t: 0.1, o: 0.35 },
  { t: 0.5, o: 1 },
].map(({ t, o }) => ({ o, d: pathOf(contours(t)) }));

// --- Emit ----------------------------------------------------------------------------------------
const out = `// GENERATED by scripts/launch-geometry.mjs from brand/launch-animation.source.json — do not edit.
// Times are Jitter frames at \`fps\`; coordinates are the export's 1280x720 canvas (before LAUNCH_OFFSET).
export const SOURCE = ${JSON.stringify({ w: doc.w, h: doc.h, fps: doc.fr, frames: doc.op })} as const;

/** The export's one easing: cubic-bezier(0.25, 0.1, 0.25, 1) (CSS "ease"), used by every moving part. */
export const EASE = ${JSON.stringify(EASE)} as const;

/** The knight: scales up in place, then glides left. */
export const MARK = ${JSON.stringify({
  size: 160,
  y: markY,
  glide: { t0: markPos.t0, t1: markPos.t1, x0: markPos.from, x1: markPos.to },
  intro: { t0: markScale.t0, t1: markScale.t1 },
  // Traced artwork in a ${W}x${H} box, drawn at \`size\`: stacked fills approximating the source's soft alpha.
  box: W,
  layers: knight,
})} as const;

/** The group the letters sit in: glides left in step with the knight, 18.7 above the canvas centre line. */
export const GROUP = ${JSON.stringify({ y: Math.round(group.y * 1e4) / 1e4, t0: group.t0, t1: group.t1, x0: group.x0, x1: group.x1 })} as const;

/** The letters, left to right: each slides left into place while fading in (the cascade starts at M). */
export const LETTERS = ${JSON.stringify(letters.map((l) => ({ ...l, tx: r4(l.tx), tx1: r4(l.tx1), ox: r4(l.ox), ox1: r4(l.ox1), x0: r4(l.x0), x1: r4(l.x1) })), null, 1)} as const;
`;
writeFileSync(`${root}apps/web/src/launch/scene.ts`, out);
console.log(`scene.ts: ${(out.length / 1024).toFixed(1)} KB; knight ${knight.map((k) => k.d.length).join('/')} chars; ${letters.length} letters`);

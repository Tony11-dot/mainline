// Derives every brand asset from brand/ (the owner's originals):
//   brand/app-icon.png              → PWA/iOS/Android/desktop app icons
//   brand/mark.png                  → in-app knight mark (tinted to the theme via CSS mask), splash
//   brand/wordmark.png              → "MainLine" lockup
// Usage: node scripts/brand.mjs
import sharp from 'sharp';
import { writeFileSync, mkdirSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const B = (f) => `${root}brand/${f}`;
const pub = `${root}apps/web/public/`;
mkdirSync(`${pub}brand`, { recursive: true });
mkdirSync(`${root}apps/mobile/assets`, { recursive: true });

export const BRAND = '#072EB8'; // sampled from the icon's blue field
const BG_LIGHT = '#F2F4F9'; // the app's page background (styles.css --bg, appearance.ts MAINLINE_LIGHT.surface)
const BG_DARK = '#121419';

const icon = sharp(B('app-icon.png'));
const png = async (img, size, file) => writeFileSync(file, await img.clone().resize(size, size).png().toBuffer());

// --- App icons -----------------------------------------------------------------
await png(icon, 192, `${pub}icon-192.png`);
await png(icon, 512, `${pub}icon-512.png`);
// Maskable: shrink the art onto its own field so the tails stay inside the 80% safe circle.
writeFileSync(
  `${pub}icon-maskable-512.png`,
  await icon.clone().resize(448, 448).extend({ top: 32, bottom: 32, left: 32, right: 32, background: '#002299' }).png().toBuffer(),
);
await png(icon, 180, `${pub}apple-touch-icon.png`);
await png(icon, 32, `${pub}favicon-32.png`);
await png(icon, 1024, `${root}apps/mobile/assets/icon-only.png`);
await png(icon, 1024, `${root}apps/desktop/src-tauri/app-icon.png`);

// --- In-app mark (trimmed, alpha kept; recoloured with CSS masks) ------------------
const markTrim = await sharp(B('mark.png')).trim().toBuffer();
writeFileSync(`${pub}brand/mark.png`, await sharp(markTrim).resize({ height: 512 }).png().toBuffer());
writeFileSync(`${pub}brand/wordmark.png`, await sharp(B('wordmark.png')).trim().resize({ height: 160 }).png().toBuffer());

// A pure-white knight for dark backgrounds (Android adaptive foreground, dark splash)
const whiteKnight = async (h) => {
  const m = await sharp(markTrim).resize({ height: h }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const d = m.data;
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255;
  return sharp(d, { raw: m.info }).png().toBuffer();
};
const tinted = async (h, hex) => {
  const m = await sharp(markTrim).resize({ height: h }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const d = m.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
  return sharp(d, { raw: m.info }).png().toBuffer();
};

// Android adaptive icon: the app icon's own artwork split into layers — its white knight (luminance
// as alpha) over its flat blue field — so the launcher shows exactly the iOS/store icon.
const ICON_FIELD = '#002299'; // the app icon's background
{
  const g = await icon.clone().resize(1024, 1024).greyscale().raw().toBuffer({ resolveWithObject: true });
  const fgPx = Buffer.alloc(1024 * 1024 * 4);
  for (let i = 0; i < 1024 * 1024; i++) {
    fgPx.fill(255, i * 4, i * 4 + 3);
    fgPx[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(((g.data[i] - 40) / (255 - 40)) * 255)));
  }
  writeFileSync(`${root}apps/mobile/assets/icon-foreground.png`, await sharp(fgPx, { raw: { width: 1024, height: 1024, channels: 4 } }).png().toBuffer());
  writeFileSync(
    `${root}apps/mobile/assets/icon-background.png`,
    await sharp({ create: { width: 1024, height: 1024, channels: 4, background: ICON_FIELD } }).png().toBuffer(),
  );
}

// Native splash (shown before the web view paints; the web launch animation continues seamlessly).
const splash = async (bg, knight) =>
  sharp({ create: { width: 2732, height: 2732, channels: 4, background: bg } })
    .composite([{ input: knight, gravity: 'center' }])
    .png()
    .toBuffer();
writeFileSync(`${root}apps/mobile/assets/splash.png`, await splash(BG_LIGHT, await tinted(420, BRAND)));
writeFileSync(`${root}apps/mobile/assets/splash-dark.png`, await splash(BG_DARK, await tinted(420, '#8FA8FF')));

// Android notification small icon: white knight silhouette (Android tints it), per density.
for (const [dpi, size] of [['mdpi', 24], ['hdpi', 36], ['xhdpi', 48], ['xxhdpi', 72], ['xxxhdpi', 96]]) {
  const dir = `${root}apps/mobile/android/app/src/main/res/drawable-${dpi}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    `${dir}/ic_stat_mainline.png`,
    await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: await whiteKnight(Math.round(size * 0.9)), gravity: 'center' }])
      .png()
      .toBuffer(),
  );
}

// The launch animation is drawn in code: scripts/launch-geometry.mjs builds apps/web/src/launch/scene.ts from
// brand/launch-animation.source.json (the Jitter export, kept as the source of truth for the choreography).

// Web Push badge: the status-bar glyph Android shows for a web notification — a white silhouette on
// transparent (the system tints it), like the native ic_stat icon above.
writeFileSync(
  `${pub}badge-96.png`,
  await sharp({ create: { width: 96, height: 96, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await whiteKnight(86), gravity: 'center' }])
    .png()
    .toBuffer(),
);

// Store listing graphics (Google Play): 512 icon + 1024×500 feature graphic.
const storeDir = `${root}apps/mobile/store/android/images/`;
mkdirSync(storeDir, { recursive: true });
await png(icon, 512, `${storeDir}icon.png`);
{
  const whiteWordmark = async (h) => {
    const m = await sharp(B('wordmark.png')).trim().resize({ height: h }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const d = m.data;
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255;
    return sharp(d, { raw: m.info }).png().toBuffer();
  };
  const field = (w, h) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2962F4"/><stop offset="0.5" stop-color="${BRAND}"/><stop offset="1" stop-color="#0423A2"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/></svg>`;
  // The wordmark already carries the knight.
  const lockup = async (w, h, wordHeight, file) => {
    const word = await whiteWordmark(wordHeight);
    const wMeta = await sharp(word).metadata();
    writeFileSync(
      file,
      await sharp(Buffer.from(field(w, h)))
        .composite([{ input: word, left: Math.round((w - wMeta.width) / 2), top: Math.round((h - wMeta.height) / 2) }])
        .flatten({ background: BRAND })
        .png()
        .toBuffer(),
    );
  };
  // The share preview for the web app's URL (Open Graph / Twitter card), the same lockup at 1200×630.
  await lockup(1200, 630, 230, `${pub}social.png`);
  const bg = field(1024, 500);
  const word = await whiteWordmark(190);
  const wMeta = await sharp(word).metadata();
  writeFileSync(
    `${storeDir}featureGraphic.png`,
    await sharp(Buffer.from(bg))
      .composite([{ input: word, left: Math.round((1024 - wMeta.width) / 2), top: Math.round((500 - wMeta.height) / 2) }])
      .flatten({ background: BRAND })
      .png()
      .toBuffer(),
  );
}

console.log('brand assets generated');

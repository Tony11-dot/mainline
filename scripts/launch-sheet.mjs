// Contact sheet of the launch frames: node scripts/launch-sheet.mjs <dir>  → <dir>/sheet-*.png
import sharp from 'sharp';
import { readdirSync } from 'node:fs';
const dir = process.argv[2];
const files = readdirSync(dir).filter((f) => /^(light|dark)-.*\d{4}\.png$/.test(f));
for (const group of new Set(files.map((f) => f.replace(/-\d{4}\.png$/, '')))) {
  const fs = files.filter((f) => f.startsWith(group + '-')).sort();
  const meta = await sharp(`${dir}/${fs[0]}`).metadata();
  const cols = meta.width > meta.height ? 4 : fs.length, w = Math.round((meta.width / meta.height > 1 ? 640 : 260)), h = Math.round((w * meta.height) / meta.width);
  const rows = Math.ceil(fs.length / cols);
  await sharp({ create: { width: cols * (w + 8), height: rows * (h + 8), channels: 3, background: '#888' } })
    .composite(await Promise.all(fs.map(async (f, i) => ({ input: await sharp(`${dir}/${f}`).resize(w, h).toBuffer(), left: (i % cols) * (w + 8) + 4, top: Math.floor(i / cols) * (h + 8) + 4 }))))
    .png()
    .toFile(`${dir}/sheet-${group}.png`);
}

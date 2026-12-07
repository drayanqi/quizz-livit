/**
 * One-off generator for public/avatars/a01.svg..a24.svg — DiceBear "Fun Emoji"
 * by Davis Uche (CC BY 4.0), Hugo's pick of 2026-12-07. The SVGs are committed:
 * the app ships zero avatar runtime dependency. Re-run after tweaking the
 * palette: `node scripts/generate-avatars.ts`. Attribution lives in
 * public/avatars/CREDITS.md and the /host footer.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAvatar } from '@dicebear/core';
import * as funEmoji from '@dicebear/fun-emoji';

const COUNT = 24;
// DESIGN.md neon accents — the emoji ride the app's own palette. DiceBear
// wants bare hex (no leading '#'): '#ff2d9c' would end up as an invalid
// fill="##ff2d9c" and a transparent background.
const PALETTE = ['ff2d9c', '35d0ff', 'ffc93c', 'ff9e1b', 'ff4d6d', '7c5cff', '3ddc97', 'ff7a5c'];

const outDir = join(dirname(fileURLToPath(import.meta.url)), '../public/avatars');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
for (let i = 1; i <= COUNT; i += 1) {
  const svg = createAvatar(funEmoji, {
    seed: `livit-${i}`,
    size: 64,
    backgroundColor: PALETTE,
    backgroundRadius: 50,
  }).toString();
  writeFileSync(join(outDir, `a${String(i).padStart(2, '0')}.svg`), svg);
}
console.log(`wrote ${COUNT} avatars to ${outDir}`);

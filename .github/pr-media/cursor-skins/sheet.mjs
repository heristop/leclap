// The cursor skins as the engine draws them, pasted on flat grounds: the docs sheet and the stills of this PR's
// evidence. `tsx sheet.mjs <cursor-sprite module> <out.png> <columns> <scale> <cell> <skin...>`: the module is this
// branch's or the merge base's, so before and after are both the engine's own pixels.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { encodePng } from '../../../packages/ffmpeg-video-composer/src/editor/presets/png-encode.ts';

const [modulePath, out, columnsArg, scaleArg, cellArg, ...skins] = process.argv.slice(2);
const { CURSOR_SKIN_COLORS, cursorSpriteImage } = await import(resolve(modulePath));
const [columns, scale, cell] = [Number(columnsArg), Number(scaleArg), Number(cellArg)];
const rows = Math.ceil(skins.length / columns);
// Every skin on a light ground, then on a dark one.
const GROUNDS = [
  [246, 246, 249],
  [24, 24, 30],
];
const [width, height] = [columns * cell, rows * cell * GROUNDS.length];
const data = new Uint8Array(width * height * 4).fill(255);

for (let i = 0; i < width * height; i++) {
  data.set(GROUNDS[Math.floor(Math.floor(i / width) / (rows * cell))], i * 4);
}

function paste(skin, cx, cy) {
  const { color, outline } = CURSOR_SKIN_COLORS[skin];
  const image = cursorSpriteImage({ skin, scale, color: color.slice(1), outline: outline.slice(1), shadow: true });
  const [left, top] = [Math.round(cx - image.width / 2), Math.round(cy - image.height / 2)];

  for (let i = 0; i < image.width * image.height; i++) {
    const at = ((top + Math.floor(i / image.width)) * width + left + (i % image.width)) * 4;
    const alpha = image.data[i * 4 + 3] / 255;

    for (let c = 0; c < 3; c++) data[at + c] = Math.round(image.data[i * 4 + c] * alpha + data[at + c] * (1 - alpha));
  }
}

for (const ground of GROUNDS.keys()) {
  for (const [i, skin] of skins.entries()) {
    const row = ground * rows + Math.floor(i / columns);

    paste(skin, ((i % columns) + 0.5) * cell, (row + 0.5) * cell);
  }
}

writeFileSync(out, encodePng({ width, height, channels: 4, data }));

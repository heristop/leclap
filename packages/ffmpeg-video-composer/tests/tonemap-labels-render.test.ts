import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeBt709Colours } from '@/core/bt709-colours';
import { TONEMAP_CHAIN } from '@/core/footage/analyzer';
import { parseCommand } from '@/platform/ffmpeg/parse-command';
import { testBuildDir } from './fixtures/build-dir';

// The tone-map ends in zscale's BT.709 output, and FFmpeg 7.1+ reads that tag: drawtext then encodes with BT.709
// (an already compensated colour, compensated twice) and an un-labelled SDR cutaway mixed with it is converted.
// The colour pass labels the tone-mapped leg like every other input. The FFmpeg on PATH needs no zscale here:
// the tone-map is stood in for by what FFmpeg 7.1+ sees after it, a frame tagged BT.709, limited range.

const here = path.dirname(fileURLToPath(import.meta.url));
const font = path.resolve(here, '../../leclap-creative-kit/src/library/fonts/Anton.ttf');
const dir = testBuildDir('tonemap-labels');
const main = path.join(dir, 'main.mp4');
const broll = path.join(dir, 'broll.mp4');
const out = path.join(dir, 'out.mp4');
const TAGS = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];

function ffmpeg(args: string[]): void {
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
}

// Y, Cb, Cr of one pixel of the first frame, then that pixel decoded with BT.709 in JS.
function sample(file: string, x: number, y: number): { yuv: number[]; rgb: number[] } {
  const frame = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    file,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'yuv420p',
    '-',
  ]);
  const [w, h] = [320, 180];
  const chroma = (y >> 1) * (w >> 1) + (x >> 1);
  const yuv = [frame[y * w + x], frame[w * h + chroma], frame[w * h * 1.25 + chroma]];
  const luma = (yuv[0] - 16) / 219;
  const r = luma + 1.5748 * ((yuv[2] - 128) / 224);
  const b = luma + 1.8556 * ((yuv[1] - 128) / 224);
  const g = (luma - 0.2126 * r - 0.0722 * b) / 0.7152;

  return { yuv, rgb: [r, g, b].map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255)) };
}

beforeAll(() => {
  fs.mkdirSync(dir, { recursive: true });
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x202020:s=320x180:r=30:d=0.2', '-pix_fmt', 'yuv420p', ...TAGS, main]);
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x3080c0:s=320x180:r=30:d=0.2', '-pix_fmt', 'yuv420p', ...TAGS, broll]);
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('a tone-mapped leg is labelled like every other input', () => {
  it('keeps drawn colours and an SDR cutaway exact after the tone-map, as FFmpeg 7.1+ reads the tags', () => {
    const graph =
      `[0:v]${TONEMAP_CHAIN}[ftm];[1:v]scale=100:180[cut];[ftm][cut]overlay=220:0,` +
      `drawtext=fontfile='${font}':text=A:fontsize=10:x=60:y=80:box=1:boxcolor=#f96f99:boxborderw=30[v]`;
    const command = `-y -i ${main} -i ${broll} -filter_complex "${graph}" -map [v] -c:v libx264 -crf 0 ${out}`;
    const encoded = encodeBt709Colours(command);

    expect(encoded).toContain(`${TONEMAP_CHAIN},setparams=colorspace=unknown[ftm]`);

    // What FFmpeg 7.1+ sees after the tone-map: a frame tagged BT.709, limited range.
    const args = parseCommand(encoded.replace(TONEMAP_CHAIN, 'setparams=colorspace=bt709:range=tv'));

    ffmpeg(args.slice(1));

    expect(Math.max(...sample(out, 40, 60).rgb.map((c, i) => Math.abs(c - [249, 111, 153][i])))).toBeLessThanOrEqual(2);
    expect(sample(out, 270, 90).yuv).toEqual(sample(broll, 50, 90).yuv);
  }, 60_000);
});

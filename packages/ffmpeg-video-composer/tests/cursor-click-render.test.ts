import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

// The click of a cursor press through a real render, measured on the output's audio: audible around each press and
// silent everywhere else; over a music bed, a steady floor with the clicks above it; without the key, no sound at all.

const buildDir = testBuildDir('cursor-click-render');
const capture = path.join(buildDir, 'capture.mp4');
const bed = path.join(buildDir, 'bed.wav');
const TRACK = {
  version: 1,
  size: [640, 480],
  events: [
    { t: 0.5, x: 200, y: 150, type: 'move' },
    { t: 1.6, x: 200, y: 150, type: 'down' },
    { t: 1.7, x: 200, y: 150, type: 'up' },
    { t: 3.4, x: 300, y: 200, type: 'down' },
    { t: 3.5, x: 300, y: 200, type: 'up' },
  ],
};

function template(click: Record<string, unknown> | undefined, global: Record<string, unknown> = {}) {
  return {
    meta: { name: 'cursor-click' },
    global: { musicEnabled: false, ...global },
    sections: [
      {
        type: 'color_background',
        name: 'walk',
        options: { backgroundColor: '#202030', duration: 5 },
        layout: {
          type: 'walkthrough',
          source: 'capture',
          geometry: { padding: 32, top: 100, bottom: 60 },
          cursor: { track: 'tour', offset: 0, ...(click && { click }) },
        },
      },
    ],
  } as unknown as TemplateDescriptor;
}

async function render(descriptor: TemplateDescriptor, extra: Partial<ProjectConfig> = {}): Promise<string> {
  const config = {
    buildDir,
    assetsDir: buildDir,
    currentLocale: 'en',
    audioConfig: { sampleRate: 48000, channelLayout: 'stereo' },
    videoConfig: { orientation: 'landscape', scale: '640:360', fps: 15 },
    userVideoPaths: { capture },
    trustedFiles: [capture, bed],
    cursorTracks: { tour: TRACK },
    ...extra,
  } as unknown as ProjectConfig;
  const output = await compile(config, descriptor, {
    onError: (error) => {
      throw error;
    },
  });

  expect(output).not.toBeNull();

  return output as string;
}

/** Peak (dBFS) of the output's audio from `from` over `length` seconds; -Infinity for silence. */
function peak(file: string, from: number, length: number): number {
  const run = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-ss',
      String(from),
      '-t',
      String(length),
      '-i',
      file,
      '-af',
      'volumedetect',
      '-vn',
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8' }
  );
  const found = run.stderr.match(/max_volume: (-?[\d.]+) dB/);

  return found ? Number(found[1]) : Number.NEGATIVE_INFINITY;
}

beforeAll(() => {
  fs.mkdirSync(buildDir, { recursive: true });
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=white:s=640x480:r=15:d=5',
    '-pix_fmt',
    'yuv420p',
    capture,
  ]);
  // A quiet bed: a 220 Hz tone at about -30 dBFS.
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'sine=f=220:d=8:sample_rate=48000',
    '-af',
    'volume=-30dB',
    bed,
  ]);
});
afterAll(() => fs.rmSync(buildDir, { recursive: true, force: true }));

describe('the click of a cursor press, in a real render', () => {
  it('is audible at each press and silent elsewhere', async () => {
    const output = await render(template({ sound: true }));
    const at = (t: number) => peak(output, t, 0.08);

    for (const t of [1.6, 3.4]) {
      expect(at(t)).toBeGreaterThan(-32);
      expect(at(t)).toBeLessThan(-18);
    }

    for (const t of [0.2, 1.0, 2.4, 4.2]) expect(at(t), `silent at ${t}`).toBeLessThan(-70);
  }, 240_000);

  it('lands a click of the second section at the concatenated time, after a crossfade', async () => {
    const second = (template({ sound: true }).sections as unknown as Array<Record<string, unknown>>)[0];
    const descriptor = {
      meta: { name: 'cursor-click-two' },
      global: { musicEnabled: false, transition: { type: 'fade', duration: 0.5 } },
      sections: [
        { type: 'color_background', name: 'intro', options: { backgroundColor: '#101018', duration: 3 } },
        { ...second, name: 'walk' },
      ],
    } as unknown as TemplateDescriptor;
    const output = await render(descriptor);
    const at = (t: number) => peak(output, t, 0.08);

    // The walkthrough starts at 3 - 0.5 = 2.5 s: its presses at 1.6 and 3.4 s land at 4.1 and 5.9 s.
    for (const t of [4.1, 5.9]) expect(at(t), `click at ${t}`).toBeGreaterThan(-32);

    // Not at the section's own times, nor over the first section or the crossfade.
    for (const t of [1.6, 2.6, 3.4, 5.0]) expect(at(t), `silent at ${t}`).toBeLessThan(-70);
  }, 60_000);

  it('adds no sound at all without the key', async () => {
    const output = await render(template(undefined));

    expect(peak(output, 0, 5)).toBeLessThan(-70);
  }, 240_000);

  it('rides over a music bed: a steady floor, the clicks above it', async () => {
    const output = await render(
      template({ sound: { volume: 0.2 } }, { musicEnabled: true, music: { name: 'bed', url: bed } })
    );
    const at = (t: number) => peak(output, t, 0.08);

    for (const t of [0.6, 1.0, 2.4, 4.2]) {
      expect(at(t), `floor at ${t}`).toBeGreaterThan(-60);
    }

    for (const t of [1.6, 3.4]) expect(at(t), `click at ${t}`).toBeGreaterThan(at(1.0) + 6);
  }, 240_000);
});

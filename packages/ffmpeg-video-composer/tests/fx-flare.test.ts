import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { FX_PRIMITIVES, FxGraphicSchema } from '@/schemas/fx.schemas';
import { parseSpriteUrl, spritePng, type SpriteSpec } from '@/editor/presets/fx-sprites';
import { hasFfmpeg, lowerGraphic, lumaAt, renderFrames, type Lowered } from './fixtures/fx-test-kit';
import { testBuildDir } from './fixtures/build-dir';

// fx "flare": a lens flare: a hot core and an anamorphic streak at `origin`, ghost discs along the line
// through the target centre that move opposite to the source.

const flare = (graphic: Record<string, unknown> = {}, options = {}): Lowered =>
  lowerGraphic({ effect: 'flare', duration: 0.6, ease: 'linear', ...graphic }, options);

const kinds = (lowered: Lowered): string[] => lowered.urls.map((url) => parseSpriteUrl(url)?.kind ?? 'bad');

describe('fx flare: schema', () => {
  it('is a registered light primitive with a ceiling of 0.35 or less and at least three look fields', () => {
    expect(FX_PRIMITIVES.flare.defaults.ceiling).toBeLessThanOrEqual(0.35);
    expect(Object.keys(FX_PRIMITIVES.flare.params).length).toBeGreaterThanOrEqual(3);

    const ok = FxGraphicSchema.parse({
      type: 'fx',
      effect: 'flare',
      origin: { x: 0.2, y: 0.3 },
      drift: { x: 0.2, y: -0.1 },
      streak: 0.6,
      angle: 10,
      ghosts: 4,
    });

    expect(ok.effect).toBe('flare');
  });

  it('rejects out-of-range fields', () => {
    for (const bad of [{ ghosts: 2 }, { ghosts: 6 }, { streak: 2 }, { angle: 120 }, { drift: { x: 2, y: 0 } }]) {
      expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'flare', ...bad }).success, JSON.stringify(bad)).toBe(
        false
      );
    }
  });
});

describe('fx flare: graph', () => {
  it('draws a halo, a core, a streak and the asked number of ghost discs from compile-time sprites', () => {
    const lowered = flare({ ghosts: 4 });

    expect(lowered.warnings).toEqual([]);
    expect(kinds(lowered)).toEqual(['disc', 'disc', 'bokeh', 'bokeh', 'bokeh', 'bokeh', 'disc']);
    expect(lowered.text).toContain('overlay');
  });

  it('seeds three to five ghosts when untuned, deterministically, and varies the look per seed', () => {
    const counts = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => flare({}, { seed }).urls.length - 3));

    for (const count of counts) expect(count).toBeGreaterThanOrEqual(3);
    for (const count of counts) expect(count).toBeLessThanOrEqual(5);

    expect(flare().text).toBe(flare().text);
    expect(new Set([1, 2, 3, 4, 5, 6].map((seed) => flare({}, { seed }).text)).size).toBeGreaterThan(1);
  });

  it('scales with intensity', () => {
    const peak = (text: string): number => Math.max(...[...text.matchAll(/aa=([\d.]+)/g)].map((m) => Number(m[1])));

    expect(peak(flare({ intensity: 0.5 }).text)).toBeLessThan(peak(flare({ intensity: 1 }).text));
  });

  it('tints with the authored colour, else warm white', () => {
    const colours = (lowered: Lowered): string[] => lowered.urls.map((url) => parseSpriteUrl(url)?.color ?? '');

    expect(colours(flare()).every((c) => /^[0-9a-f]{6}$/.test(c))).toBe(true);
    expect(colours(flare({ color: '#3366ff' }))[0]).not.toBe(colours(flare())[0]);
  });

  it('repeats a pass by looping one pass-long clip per piece, not one branch per pass', () => {
    const once = flare({ ghosts: 3 });
    const thrice = flare({ ghosts: 3, repeat: 3, every: 1 });

    expect(thrice.urls).toEqual(once.urls);
    expect(thrice.text.match(/loop=loop=2:size=30:start=0/g)?.length).toBe(once.urls.length);
    expect(once.text).not.toContain('loop=');
  });

  it('shows one still faint core under reduced motion, with no streak, ghosts or drift', () => {
    const reduced = flare({ ghosts: 5, repeat: 2, every: 1 }, { energy: 0 });

    expect(reduced.warnings).toEqual([]);
    expect(kinds(reduced)).toEqual(['disc']);
    expect(reduced.text).not.toContain('loop=');
    expect(Math.max(...[...reduced.text.matchAll(/aa=([\d.]+)/g)].map((m) => Number(m[1])))).toBeLessThanOrEqual(0.12);
  });

  it('skips with a warning when scale is missing', () => {
    const missing = flare({}, { has: (f: string) => f !== 'scale' });

    expect(missing.filters).toEqual([]);
    expect(missing.warnings.join()).toContain('fx_skipped');
  });

  it('survives a tiny target: every size is an even number of at least 2 px, no NaN', () => {
    const tiny = flare({ target: { x: 0, y: 0, w: 16, h: 16 }, ghosts: 5, angle: 30 });

    expect(tiny.text).not.toMatch(/NaN|Infinity|undefined/);
    for (const m of tiny.text.matchAll(/scale=(\d+):(\d+)/g)) {
      expect(Number(m[1]) % 2).toBe(0);
      expect(Number(m[2]) % 2).toBe(0);
      expect(Number(m[1])).toBeGreaterThanOrEqual(2);
      expect(Number(m[2])).toBeGreaterThanOrEqual(2);
    }
  });
});

describe.skipIf(!hasFfmpeg())('fx flare render', () => {
  const W = 640;
  const H = 360;
  const BLACK = `color=c=black:s=${W}x${H}:r=30:d=3`;
  const SOURCE = `testsrc2=s=${W}x${H}:r=30:d=3`;
  const dir = testBuildDir('fx-flare');
  const opts = { scale: `${W}:${H}`, at: 0.3 };
  let still: Buffer[] = [];
  let moved: Buffer[] = [];
  let plain: Buffer[] = [];
  let pulsed: Buffer[] = [];

  beforeAll(() => {
    const geometry = { origin: { x: 0.2, y: 0.3 }, ghosts: 3, angle: 0, streak: 0.5 };
    const base = { base: BLACK, width: W, height: H, seconds: 1.2, dir };

    still = renderFrames({ ...base, name: 'still' }, flare({ ...geometry, drift: { x: 0, y: 0 } }, opts));
    moved = renderFrames({ ...base, name: 'moved' }, flare({ ...geometry, drift: { x: 0.2, y: 0 } }, opts));

    const pulse = { base: SOURCE, width: W, height: H, seconds: 3, dir };

    plain = renderFrames({ ...pulse, name: 'plain' }, null);
    pulsed = renderFrames(
      { ...pulse, name: 'pulsed' },
      flare({ ...geometry, duration: 0.5, repeat: 2, every: 1.5 }, opts)
    );
  }, 120000);

  const PEAK = 13;
  const brightest = (frame: Buffer): number => frame.subarray(0, W * H).reduce((a, b) => Math.max(a, b), 0);
  const near = (frame: Buffer, x: number, y: number): number => {
    let best = 0;

    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) best = Math.max(best, lumaAt(frame, W, x + dx, y + dy));
    }

    return best;
  };

  it('lights a hot core at the origin and a ghost mirrored through the centre, nothing off the line', () => {
    const frame = still[PEAK];

    expect(near(frame, 128, 108)).toBeGreaterThan(60);
    // The ghost at k = 1: the point reflection of (128, 108) through the centre (320, 180).
    expect(near(frame, 512, 252)).toBeGreaterThan(30);
    // Same distance from the centre, but off the line.
    expect(near(frame, 512, 108)).toBeLessThan(20);
    expect(near(frame, 320, 340)).toBeLessThan(20);
  });

  it('stays black before it starts and after it ends', () => {
    expect(brightest(still[3])).toBe(16);
    expect(brightest(still[Math.floor(1.1 * 30)])).toBe(16);
  });

  it('moves the source with drift and the ghosts the other way', () => {
    const early = 11;
    const late = 17;
    // Luma-weighted mean column of a row segment.
    const centroid = (frame: Buffer, row: number, from: number, to: number): number => {
      let total = 0;
      let weight = 0;

      for (let x = from; x < to; x++) {
        const v = lumaAt(frame, W, x, row) - 16;

        total += v * x;
        weight += v;
      }

      return total / Math.max(1, weight);
    };

    // The source drifts right by 0.2 of the width over the pass.
    expect(centroid(moved[late], 108, 0, 320)).toBeGreaterThan(centroid(moved[early], 108, 0, 320) + 8);
    expect(Math.abs(centroid(still[late], 108, 0, 320) - centroid(still[early], 108, 0, 320))).toBeLessThan(3);
    // The mirror ghost (k = 1) travels the same distance the other way.
    expect(centroid(moved[late], 252, 440, W)).toBeLessThan(centroid(moved[early], 252, 440, W) - 8);
    expect(Math.abs(centroid(still[late], 252, 440, W) - centroid(still[early], 252, 440, W))).toBeLessThan(3);
  });

  it('gates per pass: frames between passes and after the last are byte-identical to the source, luma and chroma', () => {
    // Passes at 0.3-0.8 and 1.8-2.3 s; the rest is 0.8-1.8 s.
    expect(pulsed[Math.round(0.55 * 30)].equals(plain[Math.round(0.55 * 30)])).toBe(false);

    for (const index of [2, 27, 33, 40, 50, 80, 89]) {
      expect(pulsed[index].equals(plain[index]), `frame ${index}`).toBe(true);
    }
    // The second pass lights again.
    expect(pulsed[Math.round(2 * 30)].equals(plain[Math.round(2 * 30)])).toBe(false);
  });

  it('never exceeds the 0.35 ceiling on black, stacked pieces included', () => {
    // Luma 16 + 219 * 0.35 on a black backdrop, one level of slack for rounding.
    const limit = 16 + 219 * 0.35 + 1;
    const peakOf = (graphic: Record<string, unknown>, name: string): number => {
      const frames = renderFrames(
        { base: BLACK, width: W, height: H, seconds: 1.2, dir, name },
        flare({ duration: 0.6, ...graphic }, opts)
      );

      return Math.max(...frames.map(brightest));
    };

    expect(peakOf({}, 'peak-default')).toBeLessThanOrEqual(limit);
    expect(peakOf({ intensity: 1 }, 'peak-full')).toBeLessThanOrEqual(limit);
    expect(peakOf({ intensity: 1, origin: { x: 0.5, y: 0.5 } }, 'peak-centre')).toBeLessThanOrEqual(limit);
    expect(peakOf({ intensity: 1, origin: { x: 0.52, y: 0.5 }, ghosts: 5 }, 'peak-near')).toBeLessThanOrEqual(limit);
    // Still a flare: the core is clearly lit.
    expect(peakOf({ intensity: 1 }, 'peak-lit')).toBeGreaterThan(16 + 219 * 0.25);
  });

  it.each([
    ['every equals duration', 0.5, 0.5],
    ['every is 16 frames', 0.5, 16 / 30],
  ])('keeps repeated passes on the every grid when %s', (_name, duration, every) => {
    const period = Math.round(every * 30);
    const frames = renderFrames(
      { base: `color=c=black:s=${W}x${H}:r=30:d=5`, width: W, height: H, seconds: 4.5, dir, name: `grid-${period}` },
      flare({ duration, every, repeat: 6, ghosts: 3 }, opts)
    );
    const start = Math.round(0.3 * 30);
    const peakFrame = (k: number): number => {
      const window = frames.slice(start + k * period, start + (k + 1) * period).map(brightest);

      return window.indexOf(Math.max(...window));
    };

    for (let k = 1; k < 6; k++) expect(peakFrame(k), `pass ${k}`).toBe(peakFrame(0));
  });

  it('leaves the output at a square pixel aspect, rotated streak included', () => {
    const lowered = flare({ angle: 25, repeat: 2, every: 1 }, opts);
    const files = lowered.urls.map((url, i) => {
      const file = path.join(dir, `sar-${i}.png`);

      fs.writeFileSync(file, spritePng(parseSpriteUrl(url) as SpriteSpec));

      return file;
    });
    const run = spawnSync(
      'ffmpeg',
      [
        '-v',
        'info',
        ...files.flatMap((file) => ['-loop', '1', '-t', '2', '-i', file]),
        '-filter_complex',
        `${SOURCE},format=yuv420p,${lowered.text},showinfo`,
        '-t',
        '1',
        '-f',
        'null',
        '-',
      ],
      { encoding: 'utf8' }
    );
    const sars = [...run.stderr.matchAll(/ sar:(\d+\/\d+) /g)].map((m) => m[1]);

    expect(run.status).toBe(0);
    expect(sars.length).toBeGreaterThan(0);
    expect(new Set(sars)).toEqual(new Set(['1/1']));
  });
});

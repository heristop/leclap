import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import type { Filter, Section } from '@/core/types';
import { lowerFx } from '@/editor/presets/fx';
import { graphicsToFilters } from '@/editor/presets/graphics';
import { lowerImpactShake } from '@/editor/presets/impact-shake';
import { impactParts } from '@/editor/presets/impact-spec';
import type { SugarContext } from '@/editor/presets/sugar-context';
import { renderFilterGraph } from '@/editor/utils/filter-graph';
import { GraphicSchema, type Graphic } from '@/schemas/graphics.schemas';

// The impact sugar: one hit that expands into a time-aligned stack of the existing primitives (a chromatic
// split, a zoom-blur pulse, a 2-frame strobe flash) plus a windowed camera shake. The expansion is checked
// as data, the lowered graph as text, and one hit through real FFmpeg: the frames around `at` differ from the
// source, the rest frames are byte-identical to it.

const FPS = 30;
const [W, H] = [640, 360];

function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-filters'], { stdio: 'pipe' });

    return true;
  } catch {
    return false;
  }
}

function sugar(warnings: string[] = [], energy = 1): SugarContext {
  return {
    duration: 6,
    scale: `${W}:${H}`,
    fps: FPS,
    isVideo: false,
    motion: { energy, seedFor: (path: string) => path.length + 7, resolveText: () => '' },
    masks: {
      available: true,
      input: (key) => `input:${key}`,
      color: (color) => color,
      warn: (message) => warnings.push(message),
      has: () => true,
      effects: lowerFx,
      shakes: lowerImpactShake,
    },
  };
}

function lower(graphics: Record<string, unknown>[], warnings: string[] = [], energy = 1): Filter[] {
  const list = graphics as unknown as Graphic[];
  const section = { name: 's', type: 'color_background', graphics: list } as unknown as Section;
  const ctx = sugar(warnings, energy);

  return [...graphicsToFilters(section, ctx, true), ...graphicsToFilters(section, ctx, false)];
}

function filterText(filter: Filter): string {
  return filter.value === undefined ? filter.type : `${filter.type}=${String(filter.value)}`;
}

function graphText(filters: Filter[]): string {
  return filters
    .filter((filter) => filter.graph)
    .map((filter) => renderFilterGraph(filter.graph ?? [], filterText, () => undefined))
    .join(',');
}

const hit = (fields: Record<string, unknown> = {}) => ({ type: 'impact', at: 1, ...fields });

describe('impact schema', () => {
  const ok = (fields: Record<string, unknown>) => GraphicSchema.safeParse({ type: 'impact', ...fields }).success;

  it('takes intensity, at, repeat and every', () => {
    expect(ok({})).toBe(true);
    expect(ok({ at: 'beat:4', intensity: 0.5, repeat: 3, every: 1.5, until: 6 })).toBe(true);
  });

  it('rejects out-of-range and unknown fields', () => {
    expect(ok({ intensity: 1.5 })).toBe(false);
    expect(ok({ repeat: 0 })).toBe(false);
    expect(ok({ repeat: 9 })).toBe(false);
    expect(ok({ every: 0.1 })).toBe(false);
    expect(ok({ effect: 'chromatic' })).toBe(false);
  });
});

describe('impact expansion', () => {
  const parts = (fields: Record<string, unknown> = {}) =>
    impactParts(hit(fields) as Extract<Graphic, { type: 'impact' }>, FPS, 1) as unknown as Record<string, unknown>[];

  it('expands to a chromatic split, a zoom-blur pulse and a strobe flash on the whole frame', () => {
    const found = parts();

    expect(found.map((part) => part.effect)).toEqual(['chromatic', 'zoom-blur', 'strobe']);

    for (const part of found) {
      expect(part).toMatchObject({ type: 'fx', target: 'frame', at: 1 });
    }
  });

  it('gives every part the same at, repeat and every, so the hits land together', () => {
    const found = parts({ at: 2, repeat: 3, every: 1.5, until: 8 });
    const chromatic = found.filter((part) => part.effect === 'chromatic');

    // The zoom-blur and the strobe repeat on their own; the chromatic split is one part per hit, on the same grid.
    expect(chromatic.map((part) => part.at)).toEqual([2, 3.5, 5]);

    for (const part of found.filter((part) => part.effect !== 'chromatic')) {
      expect(part).toMatchObject({ at: 2, repeat: 3, every: 1.5, until: 8 });
    }
  });

  it('keeps every part on one hit-to-hit gap when `every` is left out', () => {
    const everies = new Set(
      parts({ repeat: 2 })
        .filter((part) => part.effect !== 'chromatic')
        .map((part) => part.every)
    );

    expect(everies.size).toBe(1);
    expect([...everies][0]).toBeGreaterThan(0.45);
  });

  it('makes the strobe a flash on the shortest pass the strobe allows (2 frames)', () => {
    const strobe = parts().find((part) => part.effect === 'strobe');

    expect(strobe).toMatchObject({ mode: 'flash' });
    expect(Number(strobe?.duration) * FPS).toBeCloseTo(2, 5);
  });

  it('lights the flash for exactly 2 frames per hit', () => {
    const text = graphText(lower([hit({ at: 1, repeat: 2, every: 1.5 })]));
    const lit = [
      ...(/lutyuv=[^;,]*?enable='([^']+)'/.exec(text)?.[1] ?? '').matchAll(/between\(t,(-?[\d.]+),([\d.]+)\)/g),
    ];

    expect(lit).toHaveLength(2);

    for (const window of lit) {
      expect((Number(window[2]) - Number(window[1])) * FPS).toBeCloseTo(2, 3);
    }
  });

  it('scales every part with intensity, and draws nothing at 0', () => {
    const full = parts({ intensity: 1 });
    const half = parts({ intensity: 0.5 });

    for (const [i, part] of full.entries()) {
      expect(Number(half[i].intensity)).toBeCloseTo(Number(part.intensity) / 2, 5);
    }

    expect(parts({ intensity: 0 })).toEqual([]);
  });
});

/** The `eof_action=pass` overlay windows of the lowered graph, in graph order: shake, chromatic hits, zoom-blur, flash. */
function windows(text: string): Array<[number, number]> {
  return [...text.matchAll(/eof_action=pass:enable='between\(t,([\d.]+),([\d.]+)\)/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
  ]);
}

describe.each([0.5, 1, 2])('impact timing at energy %s', (energy) => {
  const fields = { at: 1, repeat: 3, every: 0.5 };
  const text = graphText(lower([hit(fields)], [], energy));
  const found = windows(text);

  it('ends the shake with the zoom-blur and starts them together', () => {
    const shake = found[0];
    // Graph order: the shake, three chromatic hits, the zoom-blur, the flash.
    const zoom = found[4];

    expect(zoom).toBeDefined();
    expect(shake).toEqual(zoom);
  });

  it('starts every part of every hit on the same frame', () => {
    const everyOfShake = Number(/mod\(t-1,([\d.]+)\)/.exec(text)?.[1]);
    const parts = impactParts(hit(fields) as Extract<Graphic, { type: 'impact' }>, FPS, energy) as unknown as Array<
      Record<string, number | string>
    >;
    const starts = parts.filter((part) => part.effect === 'chromatic').map((part) => Number(part.at));
    const zoom = parts.find((part) => part.effect === 'zoom-blur');
    const strobe = parts.find((part) => part.effect === 'strobe');

    expect(Number(zoom?.every)).toBeCloseTo(everyOfShake, 5);
    expect(Number(strobe?.every)).toBeCloseTo(everyOfShake, 5);
    expect(starts).toHaveLength(3);

    for (const [k, start] of starts.entries()) {
      expect(start).toBeCloseTo(1 + k * everyOfShake, 5);
    }
  });
});

describe('impact shake reach', () => {
  const reach = (intensity: number): number => {
    const text = graphText(lower([hit({ intensity })]));
    const size = /crop=(\d+):/.exec(text)?.[1];

    return size === undefined ? 0 : (W - Number(size)) / 2;
  };

  it('never shakes less at a higher intensity, and a milder hit shakes less than a hard one', () => {
    const levels = [0.05, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 1].map(reach);

    for (const [i, value] of levels.slice(1).entries()) {
      expect(value).toBeGreaterThanOrEqual(levels[i]);
    }

    expect(reach(0.2)).toBeLessThan(reach(0.8));
    expect(reach(0)).toBe(0);
  });
});

describe('impact flash warning', () => {
  it('warns when the flash is dropped inside the first third of a section', () => {
    const warnings: string[] = [];

    lower([hit({ at: 0.1 })], warnings);

    expect(warnings.filter((w) => w.includes('impact_flash_dropped'))).toHaveLength(1);
  });

  it('warns when another pulse is too close to the hit', () => {
    const warnings: string[] = [];

    lower([{ type: 'fx', effect: 'strobe', at: 1, duration: 0.5, rate: 3 }, hit({ at: 1.04 })], warnings);

    expect(warnings.some((w) => w.includes('impact_flash_dropped'))).toBe(true);
  });

  it('stays quiet when the flash lands', () => {
    const warnings: string[] = [];

    lower([hit({ at: 1, repeat: 2, every: 1.5 })], warnings);

    expect(warnings).toEqual([]);
  });

  it('stays quiet under reduced motion', () => {
    const warnings: string[] = [];

    lower([hit({ at: 0.1 })], warnings, 0);

    expect(warnings).toEqual([]);
  });
});

describe('impact lowering', () => {
  it('lowers to the existing primitives only: chromatic, zoom-blur, strobe and a windowed shake', () => {
    const warnings: string[] = [];
    const filters = lower([hit()], warnings);
    const text = graphText(filters);

    expect(warnings).toEqual([]);
    expect(filters.every((filter) => filter.type === 'graph')).toBe(true);
    expect(text).toContain('rgbashift');
    expect(text).toContain('lutyuv');
    expect(text).toContain('crop=');
    expect(text).toMatch(/overlay=0:0:eof_action=pass:enable='between\(t,1,/);
  });

  it('aligns the shake window with the parts: same start, same repeat and spacing', () => {
    const text = graphText(lower([hit({ at: 1, repeat: 2, every: 2 })]));

    expect(text).toContain('between(t,1,3.');
    expect(text).toContain('mod(t-1,2)');
  });

  it('snaps `at` to the frame grid', () => {
    const text = graphText(lower([hit({ at: 1.01 })]));

    expect(text).toContain('between(t,1,');
    expect(text).not.toMatch(/[^\d.]1\.01[^\d]/);
  });

  it('draws nothing under reduced motion', () => {
    const section = { name: 's', type: 'color_background', graphics: [hit()] } as unknown as Section;
    const ctx = sugar();

    ctx.motion = { energy: 0, seedFor: () => 1, resolveText: () => '' };

    expect(graphicsToFilters(section, ctx, true)).toEqual([]);
  });

  it('is deterministic for a given seed', () => {
    expect(graphText(lower([hit({ seed: 3 })]))).toBe(graphText(lower([hit({ seed: 3 })])));
  });

  it('joins the strobes of the section in one pulse train (an authored strobe and the hit never overlap)', () => {
    const text = graphText(lower([{ type: 'fx', effect: 'strobe', at: 1, duration: 2 }, hit({ at: 1 })]));
    const trains = [...text.matchAll(/lutyuv=[^;,]*?enable='([^']+)'/g)].map((m) => m[1]);
    const pulses = trains
      .flatMap((train) => [...train.matchAll(/between\(t,(-?[\d.]+),([\d.]+)\)/g)])
      .map((m) => [Number(m[1]), Number(m[2])])
      .sort((a, b) => a[0] - b[0]);

    expect(pulses.length).toBeGreaterThan(1);

    for (const [i, pulse] of pulses.slice(1).entries()) {
      expect(pulse[0]).toBeGreaterThanOrEqual(pulses[i][1]);
    }
  });
});

describe.skipIf(!hasFfmpeg())('impact render', () => {
  const BASE =
    `color=c=0x303a50:s=${W}x${H}:r=${FPS}:d=3,format=yuv420p,` +
    'drawbox=x=120:y=90:w=200:h=120:color=white:t=fill,drawbox=x=360:y=160:w=140:h=100:color=0xe04030:t=fill';

  function render(filters: Filter[] | null): Buffer[] {
    const graph = filters ? graphText(filters) : '';
    const raw = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        graph ? `${BASE},${graph}` : BASE,
        '-f',
        'rawvideo',
        '-pix_fmt',
        'yuv420p',
        '-',
      ],
      { maxBuffer: 1 << 30 }
    );
    const size = W * H * 1.5;

    return Array.from({ length: Math.floor(raw.length / size) }, (_, i) => raw.subarray(i * size, (i + 1) * size));
  }

  // One hit at 1 s (frame 30), then a rest: the lowering's passes end well before frame 60.
  const filters = lower([hit({ at: 1 })]);

  it('differs from the source in the frames after `at` and leaves every rest frame byte-identical', () => {
    const plain = render(null);
    const hitFrames = render(filters);

    expect(hitFrames).toHaveLength(plain.length);

    // Before the hit and once it has settled: the frames are the source's.
    for (const i of [0, 10, 29, 55, 70, 89]) {
      expect(hitFrames[i].equals(plain[i]), `rest frame ${i}`).toBe(true);
    }

    // Around the hit: the frames moved.
    const moved = [30, 31, 33, 36, 40].filter((i) => !hitFrames[i].equals(plain[i]));

    expect(moved.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps the output 1:1 SAR and the frame size', () => {
    const out = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `${BASE},${graphText(filters)}`,
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height,sample_aspect_ratio',
        '-of',
        'csv=p=0',
      ],
      { encoding: 'utf-8' }
    );

    expect(out.trim()).toBe(`${W},${H},1:1`);
  });

  it('repeats: the second hit lands where `every` says, and the gap between stays source', () => {
    const repeating = lower([hit({ at: 0.5, repeat: 2, every: 1.5 })]);
    const plain = render(null);
    const frames = render(repeating);

    // Hits start at frames 15 and 60; frames 40-55 sit between them.
    expect(frames[18].equals(plain[18])).toBe(false);
    expect(frames[63].equals(plain[63])).toBe(false);
    const differing = frames.map((frame, i) => (frame.equals(plain[i]) ? -1 : i)).filter((i) => i >= 0);

    expect(differing.filter((i) => i >= 40 && i <= 55)).toEqual([]);
  });
});

import { describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { lookToFilters, type LookContext } from '@/editor/presets/looks';
import { LookSchema } from '@/schemas/effects-visual.schemas';
import { RETRO_LOOK_DEFAULTS, RETRO_LOOK_OPTIONS } from '@/schemas/retro-look.schemas';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { renderFilterGraph } from '@/editor/utils/filter-graph';
import { validateTakeEdits } from '@/services/take-validation';
import { collectRetroLookWarnings } from '@/services/retro-look-lint';
import type { Filter, LookInput } from '@/core/types';

// The four retro looks lowered before options existed: the bare presets must stay byte-identical.
const GOLDEN = JSON.parse(
  readFileSync(new URL('./fixtures/retro-looks-golden.json', import.meta.url), 'utf8')
) as Record<string, Filter[]>;
const RETRO = ['vhs', 'vhs-tracking', 'super-8', 'old-film'] as const;

const render = (filter: Filter): string => {
  if (filter.graph) return renderFilterGraph(filter.graph, render, () => undefined);
  const options = filter.values
    ? Object.entries(filter.values)
        .map(([k, v]) => `${k}=${v}`)
        .join(':')
    : String(filter.value ?? '');
  return options ? `${filter.type}=${options}` : filter.type;
};
const chain = (filters: Filter[]) => filters.map(render).join(',');
const of = (filters: Filter[], type: string) => filters.filter((f) => f.type === type);
const valueOf = (filters: Filter[], type: string) => String(of(filters, type)[0]?.value ?? '');
const look = (preset: string, options?: Record<string, unknown>, strength?: number): LookInput =>
  ({ preset, ...(options && { options }), ...(strength !== undefined && { strength }) }) as LookInput;
const withGlow = (scale = '1280:720') => {
  const warn = vi.fn();
  const ctx: LookContext = { scale, masks: { has: () => true, warn } };
  return { ctx, warn };
};
const flatFilters = (filters: Filter[]): Filter[] =>
  filters.flatMap((f) => (f.graph ? f.graph.flatMap((c) => flatFilters(c.filters)) : [f]));

describe('retro look options: schema', () => {
  it.each([
    'vhs',
    { preset: 'vhs' },
    { preset: 'vhs-tracking', strength: 0.5, options: { tracking: 'rare', bleed: 2, noise: 0, headSwitch: false } },
    { preset: 'super-8', options: { grain: 1.5, weave: 0, flicker: 2, warmth: 0.4, fps: 24, halation: 1 } },
    {
      preset: 'old-film',
      strength: 0,
      options: {
        tone: 'cyan',
        grain: 3,
        scratches: 0,
        dust: 2,
        vignette: 2,
        weave: 1,
        flicker: 0,
        fps: 18,
        halation: 0,
      },
    },
    { preset: 'teal-orange', strength: 0.4 },
  ])('accepts %j', (value) => {
    expect(LookSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    ['an option of another look', { preset: 'super-8', options: { tracking: 'off' } }, ['options']],
    ['an out-of-range amount', { preset: 'vhs', options: { bleed: 4 } }, ['options', 'bleed']],
    ['a negative amount', { preset: 'old-film', options: { dust: -1 } }, ['options', 'dust']],
    ['an unknown tone', { preset: 'old-film', options: { tone: 'blue' } }, ['options', 'tone']],
    ['a cadence that is not 16/18/24', { preset: 'super-8', options: { fps: 20 } }, ['options', 'fps']],
    ['options on a non-retro look', { preset: 'cinematic', options: {} }, []],
    ['a strength above 1', { preset: 'vhs', strength: 1.5 }, ['strength']],
  ])('rejects %s', (_, value, path) => {
    const result = LookSchema.safeParse(value);
    expect(result.success).toBe(false);
    const paths = result.error!.issues.flatMap((issue) => [
      issue.path,
      ...((issue as { errors?: { path: PropertyKey[] }[][] }).errors ?? []).flat().map((e) => e.path),
    ]);
    expect(paths.some((p) => path.every((key, i) => p[i] === key))).toBe(true);
  });

  it('lets a retro look take a strength (no look_strength_unsupported)', () => {
    const template = { sections: [{ type: 'video', name: 'c', options: { duration: 2 }, look: look('vhs', {}, 0.5) }] };
    expect(validateTakeEdits(template as never).map((e) => e.code)).not.toContain('look_strength_unsupported');
  });
});

describe('retro look options: bare presets are unchanged', () => {
  it.each(RETRO)('%s, {preset}, {preset, strength: 1, options: {}} and a 720p context lower to the golden', (name) => {
    expect(lookToFilters(name)).toEqual(GOLDEN[name]);
    expect(lookToFilters(look(name))).toEqual(GOLDEN[name]);
    expect(lookToFilters(look(name, {}, 1))).toEqual(GOLDEN[name]);
    expect(lookToFilters(name, { scale: '1280:720', masks: { has: () => false, warn: () => {} } })).toEqual(
      GOLDEN[name]
    );
  });

  it.each(RETRO)('%s: RETRO_LOOK_DEFAULTS lists every option at the value the bare preset uses', (name) => {
    expect(Object.keys(RETRO_LOOK_DEFAULTS[name]).sort()).toEqual(Object.keys(RETRO_LOOK_OPTIONS[name].shape).sort());
    expect(RETRO_LOOK_OPTIONS[name].safeParse(RETRO_LOOK_DEFAULTS[name]).success).toBe(true);
    expect(lookToFilters(look(name, RETRO_LOOK_DEFAULTS[name]))).toEqual(GOLDEN[name]);
    expect(lookToFilters(look(name, RETRO_LOOK_DEFAULTS[name]), withGlow().ctx)).toEqual(
      lookToFilters(name, withGlow().ctx)
    );
  });

  it.each(['vhs', 'vhs-tracking'])('%s stays byte-identical at 1080p and with blend available', (name) => {
    expect(lookToFilters(name, withGlow('1920:1080').ctx)).toEqual(GOLDEN[name]);
  });
});

describe('retro look options: vhs', () => {
  const bands = (filters: Filter[]) =>
    of(filters, 'drawbox').filter((f) => !String(f.values?.y).startsWith('ih-')) as Filter[];
  const windows = (filters: Filter[]) =>
    bands(filters).map((f) => {
      const m = /between\(mod\(t,([\d.]+)\),([\d.]+),([\d.]+)\)/.exec(String(f.values?.enable))!;
      return { cycle: Number(m[1]), from: Number(m[2]), to: Number(m[3]) };
    });

  it('tracking "off" turns vhs-tracking into vhs, "occasional" turns vhs into vhs-tracking', () => {
    expect(lookToFilters(look('vhs-tracking', { tracking: 'off' }))).toEqual(GOLDEN.vhs);
    expect(lookToFilters(look('vhs', { tracking: 'occasional' }))).toEqual(GOLDEN['vhs-tracking']);
  });

  it('tracking "constant" rolls the band all the time; "rare" once in 6 s', () => {
    const constant = windows(lookToFilters(look('vhs', { tracking: 'constant' })));
    expect(new Set(constant.map((w) => w.cycle))).toEqual(new Set([1.44]));
    expect(Math.max(...constant.map((w) => w.to))).toBe(1.44);
    const rare = windows(lookToFilters(look('vhs', { tracking: 'rare' })));
    expect(new Set(rare.map((w) => w.cycle))).toEqual(new Set([6]));
    expect(Math.max(...rare.map((w) => w.to))).toBe(1.44);
  });

  it('bleed scales the chroma-only blur, and 0 drops it', () => {
    const chroma = (filters: Filter[]) =>
      of(filters, 'gblur')
        .map((f) => String(f.value))
        .find((v) => v.includes('planes=6'));
    expect(chroma(lookToFilters(look('vhs', { bleed: 2 })))).toBe('sigma=10:sigmaV=1.2:planes=6');
    expect(chroma(lookToFilters(look('vhs', { bleed: 0 })))).toBeUndefined();
  });

  it('noise scales the tape noise, and 0 drops it', () => {
    expect(valueOf(lookToFilters(look('vhs', { noise: 2 })), 'noise')).toBe('c0s=36:c1s=56:c2s=56:allf=t:all_seed=7');
    expect(of(lookToFilters(look('vhs', { noise: 0 })), 'noise')).toEqual([]);
  });

  it('headSwitch false removes the bottom tear', () => {
    const filters = lookToFilters(look('vhs', { headSwitch: false }));
    expect(of(filters, 'drawbox')).toEqual([]);
  });
});

describe('retro look options: super-8', () => {
  it('grain scales the noise and 0 drops it', () => {
    expect(valueOf(lookToFilters(look('super-8', { grain: 2 })), 'noise')).toBe(
      'c0s=40:c1s=12:c2s=12:allf=t:all_seed=11'
    );
    expect(of(lookToFilters(look('super-8', { grain: 0 })), 'noise')).toEqual([]);
  });

  it('weave scales the drift and its crop margin, and 0 drops the crop', () => {
    const crop = valueOf(lookToFilters(look('super-8', { weave: 2 })), 'crop');
    expect(crop).toContain('w=iw-16:h=ih-16');
    expect(crop).toContain('8+4*(0.6*sin');
    const none = lookToFilters(look('super-8', { weave: 0 })).map((f) => f.type);
    expect(none).not.toContain('crop');
    expect(none).not.toContain('setsar');
  });

  it('flicker scales the exposure steps, and 0 leaves only the saturation', () => {
    expect(valueOf(lookToFilters(look('super-8', { flicker: 2 })), 'hue')).toMatch(/^s=1\.3:b='0\.8\*\(.*\+0\.3\*sin/);
    expect(valueOf(lookToFilters(look('super-8', { flicker: 0 })), 'hue')).toBe('s=1.3');
  });

  it('warmth 0 gives neutral channel curves; 2 pushes red up and blue down', () => {
    const curves = (options: Record<string, unknown>) => {
      const value = valueOf(lookToFilters(look('super-8', options)), 'curves');
      return Object.fromEntries([...value.matchAll(/([rgb])='([^']+)'/g)].map((m) => [m[1], m[2]]));
    };
    const neutral = curves({ warmth: 0 });
    expect(neutral.r).toBe(neutral.g);
    expect(neutral.b).toBe(neutral.g);
    const golden = curves({ warmth: 2 });
    expect(golden.r).toContain('0.5/0.77');
    expect(golden.b).toContain('0.5/0.19');
  });

  it('fps sets the cadence of the flicker and the gate jumps', () => {
    const filters = lookToFilters(look('super-8', { fps: 24 }));
    expect(valueOf(filters, 'hue')).toContain('floor(t*24)');
    expect(valueOf(filters, 'crop')).toContain('floor(t*24)');
    expect(chain(filters)).not.toContain('floor(t*18)');
  });
});

describe('retro look options: old-film', () => {
  const curves = (options: Record<string, unknown>) => {
    const value = valueOf(lookToFilters(look('old-film', options)), 'curves');
    return Object.fromEntries([...value.matchAll(/([rgb])='([^']+)'/g)].map((m) => [m[1], m[2]]));
  };
  const mid = (points: string) => Number(/0\.5\/([\d.]+)/.exec(points)?.[1]);

  it('tone mono is neutral, cyan is blue-green, sepia (default) is warm', () => {
    const mono = curves({ tone: 'mono' });
    expect(mono.r).toBe(mono.g);
    expect(mono.b).toBe(mono.g);
    const cyan = curves({ tone: 'cyan' });
    expect(mid(cyan.b)).toBeGreaterThan(mid(cyan.g));
    expect(mid(cyan.g)).toBeGreaterThan(mid(cyan.r));
    const sepia = curves({});
    expect(mid(sepia.r)).toBeGreaterThan(mid(sepia.b));
  });

  it('scratches and dust set the mark density, 0 removes them', () => {
    const marks = (options: Record<string, unknown>) => of(lookToFilters(look('old-film', options)), 'drawbox');
    const light = (filters: Filter[]) => filters.filter((f) => f.values?.c === 'white@0.4').length;
    const line = (filters: Filter[]) => filters.filter((f) => f.values?.c === 'black@0.45').length;
    const specks = (filters: Filter[]) =>
      filters.filter((f) => /^(black@0\.7|white@0\.55)$/.test(String(f.values?.c))).length;
    expect(light(marks({}))).toBe(7);
    expect(light(marks({ scratches: 2 }))).toBe(14);
    expect(line(marks({ scratches: 0 })) + light(marks({ scratches: 0 }))).toBe(0);
    expect(specks(marks({}))).toBe(22);
    expect(specks(marks({ dust: 2 }))).toBe(44);
    expect(specks(marks({ dust: 0 }))).toBe(0);
    expect(marks({ scratches: 0, dust: 0 })).toEqual([]);
  });

  it('vignette sets the depth, 0 removes it', () => {
    expect(valueOf(lookToFilters(look('old-film', { vignette: 1.5 })), 'vignette')).toBe('angle=1.571');
    expect(valueOf(lookToFilters(look('old-film', { vignette: 0.5 })), 'vignette')).toBe('angle=0.524');
    expect(of(lookToFilters(look('old-film', { vignette: 0 })), 'vignette')).toEqual([]);
  });

  it('grain, weave, flicker and fps behave like super-8', () => {
    expect(valueOf(lookToFilters(look('old-film', { grain: 2 })), 'noise')).toBe('c0s=60:allf=t:all_seed=23');
    expect(lookToFilters(look('old-film', { weave: 0 })).map((f) => f.type)).not.toContain('crop');
    const flickerless = of(lookToFilters(look('old-film', { flicker: 0 })), 'hue').map((f) => String(f.value));
    expect(flickerless).toEqual(['s=0']);
    expect(chain(lookToFilters(look('old-film', { fps: 24 })))).not.toContain('floor(t*16)');
  });
});

describe('retro look options: strength', () => {
  it.each(RETRO)('%s at strength 0 lowers to nothing', (name) => {
    expect(lookToFilters(look(name, {}, 0))).toEqual([]);
  });

  it('pulls every super-8 component halfway toward the footage at 0.5', () => {
    const filters = lookToFilters(look('super-8', {}, 0.5));
    expect(valueOf(filters, 'noise')).toBe('c0s=10:c1s=3:c2s=3:allf=t:all_seed=11');
    expect(valueOf(filters, 'hue')).toMatch(/^s=1\.15:b='0\.2\*/);
    // r: 0.5 → 0.65 at full strength, so 0.575 halfway
    expect(valueOf(filters, 'curves')).toContain("r='0/0.015 0.25/0.265 0.5/0.575");
    expect(valueOf(filters, 'crop')).toContain('w=iw-4:h=ih-4');
  });

  it('keeps some colour in old-film below full strength, and halves the vhs bleed', () => {
    expect(of(lookToFilters(look('old-film', {}, 0.5)), 'hue')[0].value).toBe('s=0.5');
    const vhs = lookToFilters(look('vhs', {}, 0.5));
    expect(of(vhs, 'gblur').map((f) => f.value)).toContain('sigma=2.5:sigmaV=0.3:planes=6');
    expect(valueOf(vhs, 'rgbashift')).toBe('rh=1:bh=-1:edge=smear');
  });
});

describe('retro look options: frame-relative grain and weave', () => {
  it.each(['1920:1080', '1080:1920'])('scales the super-8 grain clump, its strength and the weave at %s', (scale) => {
    const filters = lookToFilters('super-8', { scale, masks: { has: () => false, warn: () => {} } });
    expect(valueOf(filters, 'gblur')).toBe('sigma=1.35:planes=1');
    expect(valueOf(filters, 'noise')).toBe('c0s=30:c1s=9:c2s=9:allf=t:all_seed=11');
    expect(valueOf(filters, 'crop')).toContain('w=iw-12:h=ih-12');
  });

  it('keeps 720p (landscape or portrait) at the designed size', () => {
    const ctx = { scale: '720:1280', masks: { has: () => false, warn: () => {} } };
    expect(lookToFilters('old-film', ctx)).toEqual(GOLDEN['old-film']);
  });
});

describe('retro look options: halation', () => {
  const graphOf = (filters: Filter[]) => filters.find((f) => f.graph);

  it.each([
    ['super-8', 0.5],
    ['old-film', 0.3],
  ] as const)('%s lays a highlight glow over the picture (opacity %s) when the build can', (name, opacity) => {
    const filters = lookToFilters(name, withGlow().ctx);
    const graph = graphOf(filters);
    expect(graph).toBeDefined();
    const inner = flatFilters([graph!]).map((f) => f.type);
    expect(inner).toEqual(expect.arrayContaining(['split', 'scale', 'lutyuv', 'gblur', 'alphamerge', 'overlay']));
    expect(chain([graph!])).toContain(`a='val*${opacity}'`);
    // the glow is scaled back to the frame
    expect(chain([graph!])).toContain('scale=1280:720');
    // the rest of the chain is the golden one
    expect(filters.filter((f) => !f.graph)).toEqual(GOLDEN[name]);
  });

  it('halation 0 adds no glow; strength scales its opacity', () => {
    expect(graphOf(lookToFilters(look('super-8', { halation: 0 }), withGlow().ctx))).toBeUndefined();
    expect(chain(lookToFilters(look('super-8', { halation: 1 }, 0.5), withGlow().ctx))).toContain("a='val*0.5'");
  });

  it('falls back to no glow, with a warning, on a build without alphamerge', () => {
    const warn = vi.fn();
    const filters = lookToFilters('super-8', { scale: '1280:720', masks: { has: (f) => f !== 'alphamerge', warn } });
    expect(graphOf(filters)).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('halation'));
  });

  it('sizes the glow to the frame', () => {
    const blur = (scale: string) =>
      flatFilters(lookToFilters('super-8', withGlow(scale).ctx))
        .filter((f) => f.type === 'gblur')
        .map((f) => String(f.value))
        .at(-1);
    expect(blur('1280:720')).toBe('sigma=3.5:planes=1');
    expect(blur('1920:1080')).toBe('sigma=5.25:planes=1');
  });
});

describe('retro look options: device filters, determinism and rendering', () => {
  const COMBOS: Array<[LookInput, LookContext | undefined]> = [
    [look('vhs', { tracking: 'constant', bleed: 3, noise: 3 }, 0.7), undefined],
    [look('super-8', { grain: 3, weave: 3, flicker: 3, warmth: 2, fps: 24, halation: 1 }), withGlow().ctx],
    [look('old-film', { tone: 'cyan', scratches: 3, dust: 3, vignette: 2, fps: 18, halation: 1 }, 0.6), withGlow().ctx],
    [look('old-film', { tone: 'mono' }), withGlow('1920:1080').ctx],
  ];

  it.each(COMBOS)('%j lowers to device filters, deterministically', (value, ctx) => {
    for (const f of flatFilters(lookToFilters(value, ctx))) expect(DEVICE_FILTERS.has(f.type)).toBe(true);
    expect(lookToFilters(value, ctx)).toEqual(lookToFilters(value, ctx));
  });

  it.each(COMBOS)(
    '%j keeps size, SAR 1:1, every frame and its timestamp',
    (value, ctx) => {
      const run = (vf: string) =>
        spawnSync(
          'ffmpeg',
          [
            '-v',
            'info',
            '-f',
            'lavfi',
            '-i',
            'testsrc=s=640x360:r=30:d=0.5',
            '-vf',
            `${vf}showinfo`,
            '-f',
            'null',
            '-',
          ],
          {
            encoding: 'utf8',
          }
        ).stderr;
      const pts = (log: string) => [...log.matchAll(/showinfo.*? pts:\s*(\d+)/g)].map((m) => Number(m[1]));
      const source = pts(run(''));
      const out = run(`${chain(lookToFilters(value, ctx))},format=yuv420p,`);
      expect(pts(out)).toEqual(source);
      expect(/showinfo.*?sar:(\d+)\/(\d+).*?s:(\d+)x(\d+)/.exec(out)?.slice(1).map(Number)).toEqual([1, 1, 640, 360]);
    },
    60_000
  );
});

describe('retro look lint', () => {
  const codes = (sectionLook: unknown, global?: unknown) =>
    collectRetroLookWarnings({
      ...(global !== undefined && { global: { look: global } }),
      sections: [{ type: 'video', name: 'c', look: sectionLook }],
    }).map((w) => `${w.code}@${w.path}`);

  it('flags a look at strength 0', () => {
    expect(codes(look('super-8', {}, 0))).toEqual(['look_strength_zero@sections[0].look.strength']);
  });

  it('flags vhs-tracking with its tracking off', () => {
    expect(codes(look('vhs-tracking', { tracking: 'off' }))).toEqual([
      'vhs_tracking_off@sections[0].look.options.tracking',
    ]);
  });

  it('flags a film look with every texture turned off', () => {
    expect(codes(look('old-film', { grain: 0, scratches: 0, dust: 0, weave: 0, flicker: 0 }))).toEqual([
      'retro_look_flat@sections[0].look.options',
    ]);
    expect(codes(look('vhs', { noise: 0, bleed: 0, headSwitch: false }))).toEqual([
      'retro_look_flat@sections[0].look.options',
    ]);
  });

  it('reads the global look too, and stays quiet on sensible looks', () => {
    expect(codes(undefined, look('vhs-tracking', { tracking: 'off' }))).toEqual([
      'vhs_tracking_off@global.look.options.tracking',
    ]);
    expect(codes('vhs')).toEqual([]);
    expect(codes(look('super-8', { grain: 2, halation: 1 }, 0.8))).toEqual([]);
  });

  it('warns when halation is asked of a build without alphamerge', () => {
    const warnings = collectRetroLookWarnings(
      { sections: [{ type: 'video', name: 'c', look: look('super-8', { halation: 1 }) }] },
      { masks: false }
    );
    expect(warnings.map((w) => w.code)).toEqual(['halation_unavailable']);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';
import { contrastRatio, parseColor, type Rgb } from '@/core/color-contrast';
import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveThemeDescriptor } from '@/core/theme/resolve';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { sectionLayoutFilters } from '@/editor/presets/layout';
import { lowerStroke } from '@/editor/presets/stroke-graphics';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { labelFitErrors } from '@/services/geometry/label-fit';
import { htmlOverflowWarnings } from '@/services/html-node/html-overflow-node';
import { testBuildDir } from './fixtures/build-dir';
import { mapCaptureRect } from '@/editor/presets/layout-comparison';
import { defaultPosterTime } from '@/services/poster-node';
import type { ComparisonLayout } from '@/schemas/layout.schemas';

// The evidence partials of @leclap/creative-kit, checked against the engine's own internals here so the kit's
// tests only need the public entry: device filters, text fit in each frame, contrast, and a real portrait render.

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');
const library = path.join(kit, 'library');

type Bag = Record<string, any>;

const partials = ['evidence-comparison', 'evidence-cards', 'evidence-walkthrough', 'evidence-synthesis'].map((id) => ({
  id,
  ...(JSON.parse(fs.readFileSync(path.join(kit, 'partials', `${id}.json`), 'utf8')) as Bag),
}));

const loadFont = (file: string): Promise<Uint8Array | null> =>
  fs.promises.readFile(path.join(library, 'fonts', file)).catch(() => null);

const COPY: Bag = {
  beforeTitle: 'A link nobody sees',
  afterTitle: 'One obvious button',
  beforeDescription: 'Add to cart is small grey text under the product copy. A click only bumps a quiet counter.',
  afterDescription: 'A primary button where the eye already is. It confirms in place and opens the cart.',
  beforeCalloutText: 'Only the count moves',
  afterCalloutText: 'The cart opens',
  beforeRect: [40, 40, 320, 160],
  afterRect: [40, 40, 320, 160],
  beforeChip: 'A faint link, no feedback',
  afterChip: 'One button, then the cart',
};
const SHORT_CHIPS: Bag = { beforeChip: 'No feedback', afterChip: 'Opens the cart' };
const CARD_COPY: Bag = {
  headline: 'MAKE ADD TO CART OBVIOUS',
  summary: 'Add to cart becomes a primary button that opens the cart',
  beforeChip: 'A faint link, no feedback',
  afterChip: 'One button, then the cart',
  outroHeadline: 'REVIEW THE CART DRAWER',
  outroSubtitle: 'Button contrast first, then focus in the drawer',
};

interface Shell {
  orientation?: 'landscape' | 'portrait';
  variant?: string;
  comparison?: Bag;
  cards?: Bag;
}

function shell({ orientation = 'landscape', variant, comparison = {}, cards = {} }: Shell = {}): Bag {
  const ref = (id: string, prefix: string, variables: Bag): Bag => ({
    type: 'partial',
    ref: id,
    prefix,
    ...(variant && { variant }),
    variables,
  });

  return {
    partials,
    global: { orientation, musicEnabled: false, fps: 30, transition: { type: 'cut' } },
    sections: [
      ref('evidence-cards', 'a_', { ...cards, outro: false }),
      ref('evidence-comparison', 'c_', comparison),
      ref('evidence-cards', 'z_', { ...cards, intro: false }),
    ],
  };
}

function expanded(template: Bag): Bag {
  const result = expandSectionsSafe(template);

  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return result.data as Bag;
}

describe('evidence partials on the engine', () => {
  it('lowers to device filters only', () => {
    const section = expanded(shell({ comparison: COPY })).sections[1] as Bag;
    const ctx = {
      duration: 8,
      scale: '1280:720',
      fps: 30,
      isVideo: false,
      layout: {
        sizes: [
          { w: 1280, h: 800 },
          { w: 1280, h: 800 },
        ],
      },
      masks: {
        available: true,
        input: (key: string) => `input:${key}`,
        color: (c: string) => c,
        warn: () => undefined,
        has: (filter: string) => DEVICE_FILTERS.has(filter),
      },
    };
    const types = (filters: Bag[]): string[] =>
      filters.flatMap((f) => (f.graph ? f.graph.flatMap((c: Bag) => types(c.filters)) : [f.type]));
    const layout = sectionLayoutFilters(section as never, ctx as never);
    const frames = (section.graphics as Bag[]).flatMap(
      (graphic, index) => lowerStroke({ graphic, at: 1.85, seed: 1, index, section, ctx } as never) ?? []
    );
    const used = types([...layout, ...frames]);

    expect(section.graphics).toHaveLength(2);
    expect(used.length).toBeGreaterThan(0);

    for (const type of used) expect(DEVICE_FILTERS.has(type), type).toBe(true);
  });

  it.each<[string, Shell]>([
    ['a landscape video', { comparison: COPY, cards: CARD_COPY }],
    ['tall captures in a landscape video', { variant: 'portraitCaptures', comparison: { ...COPY, ...SHORT_CHIPS } }],
    [
      'a portrait video',
      {
        orientation: 'portrait',
        variant: 'portrait',
        comparison: { ...COPY, ...SHORT_CHIPS },
        cards: { ...CARD_COPY, ...SHORT_CHIPS },
      },
    ],
  ])(
    'fits its labels and its html copy in %s',
    async (name, options) => {
      // The cards have no captures variant: only the comparison takes portraitCaptures.
      const template = shell(options);

      if (name.startsWith('tall')) {
        template.sections = [template.sections[1]];
      }

      const sections = expanded(template);

      expect(await labelFitErrors(sections as never, { loadFont })).toEqual([]);
      expect(await htmlOverflowWarnings(sections as never, loadFont)).toEqual([]);
    },
    90_000
  );

  it('a wipe comparison expands to reveal wipe with one label set', () => {
    const section = expanded(shell({ comparison: { ...COPY, reveal: 'wipe' } })).sections[1] as Bag;
    const named = (list: Bag[]) => list.map((item) => String(item.name ?? ''));

    expect((section.layout as Bag).reveal).toBe('wipe');
    // Of the before side only its pill is left, on the left of the one pane.
    expect(named(section.inputs as Bag[]).filter((name) => name.startsWith('before'))).toEqual(['before_pill']);
    expect(named(section.inputs as Bag[])).toContain('after_text');
    expect(named(section.inputs as Bag[])).toContain('after_callout');
    expect(section.graphics).toHaveLength(1);
  });

  it('a wipe comparison hands its look to layout.wipe, the viewport direction first', () => {
    const wipeOf = (vars: Bag) =>
      (expanded(shell({ comparison: { ...COPY, ...vars } })).sections[1] as Bag).layout.wipe;
    const house = {
      wipeDirection: 'top',
      wipeDuration: 1.2,
      wipeEase: 'linear',
      wipeHandle: false,
      wipeColor: '#000000',
    };

    expect(wipeOf({ reveal: 'wipe' })).toEqual({
      from: 'right',
      duration: 0.8,
      ease: 'in-out',
      handle: true,
      divider: { color: '#FFFFFF' },
    });
    expect(wipeOf({ reveal: 'wipe', ...house })).toEqual({
      from: 'top',
      duration: 1.2,
      ease: 'linear',
      handle: false,
      divider: { color: '#000000' },
    });
    expect(wipeOf({ reveal: 'wipe', ...house, wipeFrom: 'left' }).from).toBe('left');
    expect(wipeOf({ wipeFrom: 'left' })).toBeUndefined();
  });

  it('a comparison without reveal expands as before', () => {
    const plain = expanded(shell({ comparison: COPY })).sections[1] as Bag;
    const explicit = expanded(shell({ comparison: { ...COPY, reveal: null } })).sections[1] as Bag;
    const sideBySide = expanded(shell({ comparison: { ...COPY, reveal: 'side-by-side' } })).sections[1] as Bag;

    expect(explicit).toEqual(plain);
    expect(sideBySide).toEqual(plain);
    expect('reveal' in (plain.layout as Bag)).toBe(false);
  });

  it('draws the callout as on-accent text on an opaque accent, at 4.5:1 or better', () => {
    const resolved = resolveThemeDescriptor(expanded(shell({ comparison: COPY }))) as Bag;
    const layers = (resolved.sections[1].inputs as Bag[]).filter((input) => String(input.name).endsWith('_callout'));
    // The value of `property` in the rule of a class, e.g. the `color` of `.c`.
    const rule = (css: string, name: string, property: string): string =>
      new RegExp(`[.]${name} [{](?:[^}]*?[; ])?${property}: ([^;}]+)`).exec(css)?.[1].trim() ?? '';

    expect(layers).toHaveLength(2);

    for (const [index, side] of ['before', 'after'].entries()) {
      const css = layers[index].css as string;
      const ink = parseColor(rule(css, 'c', 'color'));
      const fill = parseColor(rule(css, side, 'background-color'));

      expect(ink?.alpha, css).toBe(1);
      expect(fill?.alpha, css).toBe(1);
      expect(contrastRatio(ink?.rgb as Rgb, fill?.rgb as Rgb)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('evidence partials: overview then focus, a real render', () => {
  const buildDir = testBuildDir('evidence-partials-overview');
  const captures = { before: path.join(buildDir, 'before.mp4'), after: path.join(buildDir, 'after.mp4') };
  const SIZE = { w: 1024, h: 768 };
  const RECT = [412, 334, 200, 100] as const;
  // Plain grey captures: the only pure green on the frame is the before highlight and its callout.
  const comparison = {
    ...COPY,
    beforeSource: 'before',
    afterSource: 'after',
    duration: 2,
    hold: { at: 1, for: 1.5 },
    focusRect: [312, 234, 400, 300],
    focusMode: 'overview-then-focus',
    beforeRect: [...RECT],
    afterRect: [...RECT],
    beforeHighlightColor: '#00FF00',
    beforeCalloutColor: '#00FF00',
    highlightContrast: 'none',
  };
  let output: string;
  let section: Bag;
  let descriptor: Bag;

  // The pure-green pixels of a region of one frame.
  async function greenPixels(at: number, crop: { x: number; y: number; w: number; h: number }): Promise<number> {
    const args = [
      '-v',
      'error',
      '-ss',
      String(at),
      '-i',
      output,
      '-vf',
      `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`,
    ];
    const { stdout } = await execFileAsync(
      'ffmpeg',
      [...args, '-vframes', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
    );
    const bytes = stdout as unknown as Buffer;
    let count = 0;

    for (let at = 0; at + 2 < bytes.length; at += 3) {
      if (bytes[at + 1] > 200 && bytes[at] < 90 && bytes[at + 2] < 90) count += 1;
    }

    return count;
  }

  // The band just outside the mapped rect's top edge, where the highlight stroke runs.
  function strokeBand(): { x: number; y: number; w: number; h: number } {
    const layout = section.layout as ComparisonLayout;
    const mapped = mapCaptureRect(
      layout,
      { pane: 0, rect: RECT },
      { width: 1280, height: 720, fps: 30, sizes: [SIZE, SIZE] }
    );

    if (!mapped) throw new Error('the highlight rect should map onto the pane');

    return { x: mapped.x, y: mapped.y - 16, w: mapped.w, h: 14 };
  }

  const CALLOUT = { x: 56, y: 556, w: 120, h: 16 };

  beforeAll(async () => {
    await fs.promises.mkdir(buildDir, { recursive: true });
    const args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x808080:size=1024x768:rate=30', '-t', '3'];

    await Promise.all(
      Object.values(captures).map((file) => execFileAsync('ffmpeg', [...args, '-pix_fmt', 'yuv420p', file]))
    );

    const template = shell({ comparison });

    template.sections = [template.sections[1]];
    descriptor = expanded(template);
    section = descriptor.sections[0] as Bag;

    const config = { buildDir, assetsDir: library, currentLocale: 'en', userVideoPaths: captures };
    const compiled = await compile(config as unknown as ProjectConfig, template as unknown as TemplateDescriptor);

    if (!compiled) throw new Error('the comparison should compile');

    output = compiled;
  }, 300_000);

  afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

  it('draws neither the highlight nor the callout over the unzoomed overview pass', async () => {
    // 1.75 s: the overview pass, where the focus pass will hold.
    expect(await greenPixels(1.75, strokeBand())).toBe(0);
    expect(await greenPixels(1.75, CALLOUT)).toBe(0);
  }, 60_000);

  it('draws them in the zoomed hold, around the zoomed rect, which is the poster moment', async () => {
    const poster = defaultPosterTime(descriptor as TemplateDescriptor);
    const band = strokeBand();

    // The overview pass (2 s), then hold.at (1 s) and half the hold.
    expect(poster).toBe(3.75);
    expect(await greenPixels(poster, band)).toBeGreaterThan(band.w);
    expect(await greenPixels(poster, CALLOUT)).toBeGreaterThan((CALLOUT.w * CALLOUT.h) / 2);
  }, 60_000);
});

describe('evidence partials: a real 720x1280 render', () => {
  const buildDir = testBuildDir('evidence-partials-portrait');
  const captures = { before: path.join(buildDir, 'before.mp4'), after: path.join(buildDir, 'after.mp4') };

  async function capture(file: string, source: string): Promise<void> {
    const args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${source}=size=392x850:rate=30`, '-t', '3'];

    await execFileAsync('ffmpeg', [...args, '-pix_fmt', 'yuv420p', file]);
  }

  async function probe(file: string): Promise<{ width: number; height: number; duration: number }> {
    const args = ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration'];
    const { stdout } = await execFileAsync('ffprobe', [...args, '-of', 'json', file]);
    const parsed = JSON.parse(stdout) as { streams: Array<{ width: number; height: number }>; format: Bag };

    return { ...parsed.streams[0], duration: Number(parsed.format.duration) };
  }

  // The mean colour of a region of one frame, as [r, g, b].
  async function colourAt(file: string, at: number, crop: string): Promise<number[]> {
    const args = ['-v', 'error', '-ss', String(at), '-i', file, '-vf', `crop=${crop},scale=1:1`, '-vframes', '1'];
    const { stdout } = await execFileAsync('ffmpeg', [...args, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
      encoding: 'buffer',
    });

    return [...(stdout as unknown as Buffer)];
  }

  beforeAll(async () => {
    await fs.promises.mkdir(buildDir, { recursive: true });
    await Promise.all([capture(captures.before, 'testsrc2'), capture(captures.after, 'smptebars')]);
  }, 60_000);

  afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

  it('renders the cards and the comparison in a portrait frame with the portrait variant', async () => {
    const comparison = {
      ...COPY,
      ...SHORT_CHIPS,
      beforeSource: 'before',
      afterSource: 'after',
      duration: 2,
      hold: { at: 1, for: 1.5 },
      beforeRect: [40, 80, 300, 200],
      afterRect: [40, 80, 300, 200],
    };
    const template = shell({ orientation: 'portrait', variant: 'portrait', comparison, cards: CARD_COPY });
    const config = { buildDir, assetsDir: library, currentLocale: 'en', userVideoPaths: captures };
    const output = await compile(config as unknown as ProjectConfig, template as unknown as TemplateDescriptor);

    expect(output, 'the evidence template should compile').not.toBeNull();

    const { width, height, duration } = await probe(output as string);

    expect([width, height]).toEqual([720, 1280]);
    // 4 s intro + (2 s capture + 1.5 s hold) + 3.4 s outro.
    expect(duration).toBeGreaterThan(10.7);
    expect(duration).toBeLessThan(11.1);

    // Mid-hold (4 s intro + 1 s + 0.75 s): the before callout is an opaque pill of the accent, #FF8AAE.
    const [red, green, blue] = await colourAt(output as string, 5.75, '200:6:88:799');

    expect(red).toBeGreaterThan(215);
    expect(green).toBeGreaterThan(105);
    expect(green).toBeLessThan(170);
    expect(blue).toBeGreaterThan(140);
  }, 300_000);
});

describe('evidence partials: the walkthrough and the synthesis card', () => {
  const STEPS = [
    { at: 0.5, text: 'The cart icon gains a count' },
    { at: 2, text: 'The drawer opens from the right' },
    { at: 4, text: 'The total updates in place' },
  ];

  function single(ref: string, variables: Bag, variant?: string): Bag {
    return {
      partials,
      global: { orientation: 'landscape', musicEnabled: false, fps: 30, transition: { type: 'cut' } },
      sections: [{ type: 'partial', ref, prefix: 'x_', ...(variant && { variant }), variables }],
    };
  }

  const captions = (section: Bag): Bag[] =>
    (section.inputs as Bag[]).filter((input) => /^caption_\d+$/.test(String(input.name)));
  const opacity = (layer: Bag): Array<{ t: number | string; v: number }> =>
    (layer.options as Bag).animate.opacity as Array<{ t: number | string; v: number }>;

  it('expands the walkthrough partial to one video section of clipSeconds with one caption per step', () => {
    const sections = expanded(single('evidence-walkthrough', { steps: STEPS, clipSeconds: 6 })).sections as Bag[];
    const layers = captions(sections[0]);

    expect(sections).toHaveLength(1);
    expect(sections[0].type).toBe('video');
    expect((sections[0].options as Bag).duration).toBe(6);
    expect(layers).toHaveLength(3);
    expect(layers.map((layer) => opacity(layer)[0].t)).toEqual([0.5, 2, 4]);
    // A caption leaves where the next one arrives; the cues name those moments.
    expect(sections[0].cues).toEqual({ walkthrough: 0.5, step2: 2, step3: 4 });
    expect(opacity(layers[0]).at(-1)).toEqual({ t: 'cue:step2', v: 0 });
    expect(opacity(layers[1]).at(-1)).toEqual({ t: 'cue:step3', v: 0 });
  });

  it('a walkthrough with a step focus expands to a walkthrough layout', () => {
    const focus = { x: 40, y: 40, w: 200, h: 100 };
    const steps = [{ ...STEPS[0], focus }, STEPS[1]];
    const sections = expanded(single('evidence-walkthrough', { steps, clipSeconds: 6 })).sections as Bag[];
    const layout = sections[0].layout as Bag;

    expect(sections).toHaveLength(1);
    expect(sections[0].type).toBe('color_background');
    expect(layout.type).toBe('walkthrough');
    expect(layout.source).toBe('captures/capture.webm');
    expect(layout.focus.style).toBe('spotlight');
    // The house spotlight is the rounded look; its dim is the look's own (0.3), not classic's 0.5.
    expect(layout.focus.look).toBe('rounded');
    expect(layout.focus.dim).toBeUndefined();
    expect(layout.focus.color).toBe('#000000');
    expect(layout.focus.steps).toEqual([{ at: 0.5, rect: focus }, { at: 2 }]);
    expect((sections[0].options as Bag).duration).toBe(6);
    expect(sections[0].cues).toEqual({ walkthrough: 0.5, step2: 2 });
    expect(captions(sections[0])).toHaveLength(2);
  });

  it('a walkthrough takes the highlight look when the style says so', () => {
    const focus = { x: 40, y: 40, w: 200, h: 100 };
    const steps = [{ ...STEPS[0], focus }, STEPS[1]];
    const variables = { steps, clipSeconds: 6, focusStyle: 'highlight', focusColor: '#112233', focusThickness: 5 };
    const layout = (expanded(single('evidence-walkthrough', variables)).sections as Bag[])[0].layout as Bag;

    expect(layout.focus).toMatchObject({ style: 'highlight', color: '#112233', thickness: 5 });
  });

  it('a spotlight walkthrough takes its dim and colour', () => {
    const steps = [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]];
    const variables = { steps, clipSeconds: 6, focusDim: 0.7, focusDimColor: '#101010' };
    const layout = (expanded(single('evidence-walkthrough', variables)).sections as Bag[])[0].layout as Bag;

    expect(layout.focus).toMatchObject({ style: 'spotlight', dim: 0.7, color: '#101010' });
  });

  it('a spotlight walkthrough takes its look and each key that adjusts it', () => {
    const steps = [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]];
    const variables = {
      steps,
      clipSeconds: 6,
      focusLook: 'lift',
      focusDesaturate: 0.5,
      focusRadius: 20,
      focusFeather: 6,
      focusGlide: false,
      focusSettle: 0.2,
      focusRingWidth: 3,
      focusRingColor: '#ff8800',
      focusRingGlow: 0.3,
      focusRingDelay: 0.1,
      focusLiftScale: 1.04,
      focusLiftShadow: 0.5,
    };
    const layout = (expanded(single('evidence-walkthrough', variables)).sections as Bag[])[0].layout as Bag;

    expect(layout.focus).toMatchObject({
      look: 'lift',
      desaturate: 0.5,
      radius: 20,
      feather: 6,
      glide: false,
      settle: 0.2,
      ring: { width: 3, color: '#ff8800', glow: 0.3, delay: 0.1 },
      lift: { scale: 1.04, shadow: 0.5 },
    });
  });

  it('a classic spotlight walkthrough keeps the look it always had', () => {
    const steps = [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]];
    const layout = (
      expanded(single('evidence-walkthrough', { steps, clipSeconds: 6, focusLook: 'classic' })).sections as Bag[]
    )[0].layout as Bag;

    expect(layout.focus).toMatchObject({ style: 'spotlight', look: 'classic' });
    // Nothing a classic spotlight would not draw: no key of a ring or a lift, so the render warns of nothing.
    expect(Object.keys((layout.focus.ring ?? {}) as Bag)).toEqual([]);
    expect(Object.keys((layout.focus.lift ?? {}) as Bag)).toEqual([]);
  });

  it('a zoom walkthrough takes its ramp and scale', () => {
    const steps = [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]];
    const variables = { steps, clipSeconds: 6, focusStyle: 'zoom', focusRamp: 0.6, focusScale: 2 };
    const layout = (expanded(single('evidence-walkthrough', variables)).sections as Bag[])[0].layout as Bag;

    expect(layout.focus).toMatchObject({ style: 'zoom', ramp: 0.6, scale: 2 });
  });

  it('a zoom walkthrough defaults to a 0.4 s ramp and fits the region', () => {
    const steps = [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]];
    const variables = { steps, clipSeconds: 6, focusStyle: 'zoom' };
    const layout = (expanded(single('evidence-walkthrough', variables)).sections as Bag[])[0].layout as Bag;

    expect(layout.focus.ramp).toBe(0.4);
    expect(layout.focus.scale).toBeUndefined();
  });

  it('a walkthrough that follows the cursor films it with the zoom camera, whatever the focus style', () => {
    const variables = {
      steps: STEPS,
      clipSeconds: 6,
      cursor: '/repo/pr/raw/desktop-after.cursor.json',
      focusFollow: 'cursor',
      focusDeadZone: 0.2,
      focusIdle: 2,
      focusMinDwell: 0.5,
      focusEasing: 'spring',
      focusDamping: 0.9,
    };
    const layout = (expanded(single('evidence-walkthrough', variables)).sections as Bag[])[0].layout as Bag;

    expect(layout.focus).toMatchObject({
      style: 'zoom',
      follow: 'cursor',
      ramp: 0.4,
      deadZone: 0.2,
      idle: 2,
      minDwell: 0.5,
      easing: 'spring',
      damping: 0.9,
      steps: STEPS.map((step) => ({ at: step.at })),
    });
  });

  it('a followed, sprung walkthrough validates: its easing is the camera enum, not a motion easing', () => {
    const variables = {
      steps: STEPS,
      clipSeconds: 6,
      cursor: '/repo/pr/raw/desktop-after.cursor.json',
      focusFollow: 'cursor',
      focusEasing: 'spring',
    };
    const result = new BaseTemplateValidator().validateTemplate(single('evidence-walkthrough', variables) as never);

    expect(result.errors ?? []).toEqual([]);
  });

  it('follow region, or follow cursor without a cursor, keeps the walkthrough as it was', () => {
    const steps = [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]];
    const base = { steps, clipSeconds: 6, focusStyle: 'zoom' };
    const plain = expanded(single('evidence-walkthrough', base));

    expect(expanded(single('evidence-walkthrough', { ...base, focusFollow: 'region' }))).toEqual(plain);
    expect((plain.sections as Bag[])[0].layout.focus.follow).toBeUndefined();

    const bare = { steps: STEPS, clipSeconds: 6 };

    expect(expanded(single('evidence-walkthrough', { ...bare, focusFollow: 'cursor' }))).toEqual(
      expanded(single('evidence-walkthrough', bare))
    );
  });

  it('a spotlight walkthrough keeps the caption fade as its ramp and takes no zoom scale', () => {
    const steps = [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]];
    const variables = { steps, clipSeconds: 6, focusRamp: 0.6, focusScale: 2 };
    const layout = (expanded(single('evidence-walkthrough', variables)).sections as Bag[])[0].layout as Bag;

    expect(layout.focus.ramp).toBe(0.3);
    expect(layout.focus.scale).toBeUndefined();
  });

  it('a walkthrough with a cursor track expands to a walkthrough layout that draws it, offset for the recorder', () => {
    const variables = { steps: STEPS, clipSeconds: 6, cursor: '/repo/pr/raw/desktop-after.cursor.json' };
    const sections = expanded(single('evidence-walkthrough', variables)).sections as Bag[];
    const layout = sections[0].layout as Bag;

    expect(sections).toHaveLength(1);
    expect(sections[0].type).toBe('color_background');
    expect(layout.type).toBe('walkthrough');
    expect(layout.focus).toBeUndefined();
    expect(layout.cursor).toEqual({
      track: '/repo/pr/raw/desktop-after.cursor.json',
      offset: -0.04,
      skin: 'arrow',
      size: 1,
      shadow: true,
      smoothing: 'medium',
      click: { effect: 'ripple', pressScale: 0.85, color: '#7C83FD' },
      idle: { after: 1.5, fade: 0.25 },
    });
  });

  describe('a comparison camera that follows the cursor', () => {
    const panes = {
      beforeSource: 'before.webm',
      afterSource: 'after.webm',
      beforeCursor: 'raw/before.cursor.json',
      afterCursor: 'raw/after.cursor.json',
    };
    const focusOf = (variables: Bag) =>
      (
        (expanded(single('evidence-comparison', { ...panes, ...variables })).sections as Bag[]).find(
          (section) => (section.layout as Bag | undefined)?.type === 'comparison'
        ) as Bag
      ).layout.focus as Bag | undefined;

    it('zooms with no rect, on the pointer, with the follow tuning', () => {
      const variables = { focusFollow: 'after', focusIdle: 2, focusEasing: 'spring', focusDamping: 1 };

      expect(focusOf(variables)).toEqual({ follow: 'after', idle: 2, easing: 'spring', damping: 1 });
      expect(focusOf({ focusFollow: 'cursor', focusRect: [10, 10, 100, 50] })).toMatchObject({
        follow: 'cursor',
        rect: [10, 10, 100, 50],
      });
    });

    it('follow region leaves the comparison as it was, and a followed one validates', () => {
      expect(focusOf({ focusFollow: 'region', focusRect: [10, 10, 100, 50] })).toEqual(
        focusOf({ focusRect: [10, 10, 100, 50] })
      );
      expect(focusOf({ focusFollow: 'region' })).toBeUndefined();

      const result = new BaseTemplateValidator().validateTemplate(
        single('evidence-comparison', { ...panes, focusFollow: 'cursor', focusEasing: 'spring' }) as never
      );

      expect(result.errors ?? []).toEqual([]);
    });

    it('a walkthrough follows its one pointer whichever pane follow names', () => {
      const bare = { steps: STEPS, clipSeconds: 6, cursor: 'raw/a.cursor.json' };
      const cursor = expanded(single('evidence-walkthrough', { ...bare, focusFollow: 'cursor' }));

      expect(expanded(single('evidence-walkthrough', { ...bare, focusFollow: 'before' }))).toEqual(cursor);
      expect(expanded(single('evidence-walkthrough', { ...bare, focusFollow: 'after' }))).toEqual(cursor);
    });
  });

  it('a comparison draws a cursor on each pane that names a track, with the walkthrough look (#259)', () => {
    const variables = {
      beforeSource: 'before.webm',
      afterSource: 'after.webm',
      afterCursor: 'raw/after.cursor.json',
      cursorSkin: 'hand',
      cursorMotionBlur: true,
    };
    const comparison = (expanded(single('evidence-comparison', variables)).sections as Bag[]).find(
      (section) => (section.layout as Bag | undefined)?.type === 'comparison'
    ) as Bag;
    const [before, after] = (comparison.layout as Bag).panes as Bag[];

    expect(before.cursor).toBeUndefined();
    expect(after.cursor).toEqual({
      track: 'raw/after.cursor.json',
      offset: -0.04,
      skin: 'hand',
      size: 1,
      shadow: true,
      smoothing: 'medium',
      click: { effect: 'ripple', pressScale: 0.85, color: '#7C83FD' },
      idle: { after: 1.5, fade: 0.25 },
      motionBlur: true,
    });
  });

  it('a walkthrough cursor takes the house look, and idle false keeps it on', () => {
    const variables = {
      steps: [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]],
      clipSeconds: 6,
      cursor: 'raw/a.cursor.json',
      cursorSkin: 'hand',
      cursorSize: 1.5,
      cursorSmoothing: 'high',
      cursorClickEffect: 'none',
      cursorPressScale: 1,
      cursorIdle: false,
      cursorOffset: 0,
    };
    const layout = (expanded(single('evidence-walkthrough', variables)).sections as Bag[])[0].layout as Bag;

    expect(layout.focus.style).toBe('spotlight');
    expect(layout.cursor).toMatchObject({
      skin: 'hand',
      size: 1.5,
      smoothing: 'high',
      click: { effect: 'none', pressScale: 1 },
      idle: false,
      offset: 0,
    });
  });

  it('a walkthrough cursor takes follow, loop and the viewport look over the house one', () => {
    const variables = {
      steps: STEPS,
      clipSeconds: 6,
      cursor: 'raw/a.cursor.json',
      cursorSkin: 'hand',
      cursorColor: '#222222',
      cursorFollow: 'page',
      cursorLoop: true,
      viewCursorSkin: 'arrow-light',
      viewCursorSize: 1.5,
      viewCursorLoop: 0.8,
    };
    const layout = (expanded(single('evidence-walkthrough', variables)).sections as Bag[])[0].layout as Bag;

    expect(layout.cursor).toMatchObject({ skin: 'arrow-light', size: 1.5, color: '#222222', follow: 'page' });
    expect(layout.cursor.loop).toEqual({ duration: 0.8 });
  });

  it.each([{ cursorVisible: false }, { viewCursorSkin: 'none' }])(
    'a walkthrough cursor hidden by %o leaves the walkthrough as it was without one',
    (hidden) => {
      const variables = { steps: STEPS, clipSeconds: 6, cursor: 'raw/a.cursor.json', ...hidden };
      const plain = expanded(single('evidence-walkthrough', { steps: STEPS, clipSeconds: 6 }));

      expect(expanded(single('evidence-walkthrough', variables))).toEqual(plain);
    }
  );

  describe('a walkthrough cursor synthesized from its steps', () => {
    const steps = [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]];
    const cursorOf = (variables: Bag) =>
      (
        (expanded(single('evidence-walkthrough', { steps, clipSeconds: 6, ...variables })).sections as Bag[])[0]
          .layout as Bag | undefined
      )?.cursor;

    it('is drawn with no track when the house asks for it', () => {
      expect(cursorOf({ cursorSynthesize: true })).toMatchObject({ synthesize: true, skin: 'arrow', offset: -0.04 });
      expect(cursorOf({ cursorSynthesize: true }).track).toBeUndefined();
    });

    it('is off by default, and without a focus step to follow', () => {
      expect(cursorOf({})).toBeUndefined();
      expect(cursorOf({ cursorSynthesize: true, steps: STEPS })).toBeUndefined();
    });

    it('lets a viewport switch it on or off, both ways', () => {
      expect(cursorOf({ viewCursorSynthesize: 'on' })).toMatchObject({ synthesize: true });
      expect(cursorOf({ cursorSynthesize: true, viewCursorSynthesize: 'off' })).toBeUndefined();
    });

    it('keeps the recorded track, which wins in the engine', () => {
      expect(cursorOf({ cursorSynthesize: true, cursor: 'raw/a.cursor.json' })).toMatchObject({
        track: 'raw/a.cursor.json',
        synthesize: true,
      });
    });

    it.each([{ cursorVisible: false }, { viewCursorSkin: 'none' }, { viewCursorVisible: 'off' }])(
      'stays hidden when %o hides the cursor',
      (hidden) => {
        expect(cursorOf({ cursorSynthesize: true, ...hidden })).toBeUndefined();
      }
    );

    it('a viewport can show it over a hidden house cursor', () => {
      expect(cursorOf({ cursorSynthesize: true, cursorVisible: false, viewCursorVisible: 'on' })).toMatchObject({
        synthesize: true,
      });
    });
  });

  describe('the click sound of a cursor (#262)', () => {
    const steps = [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]];
    const walkSound = (variables: Bag) =>
      (
        (
          expanded(single('evidence-walkthrough', { steps, clipSeconds: 6, cursor: 'raw/a.cursor.json', ...variables }))
            .sections as Bag[]
        )[0].layout as Bag
      ).cursor.click as Bag;
    const paneSound = (variables: Bag) => {
      const comparison = (
        expanded(
          single('evidence-comparison', {
            beforeSource: 'before.webm',
            afterSource: 'after.webm',
            beforeCursor: 'raw/before.cursor.json',
            afterCursor: 'raw/after.cursor.json',
            ...variables,
          })
        ).sections as Bag[]
      ).find((section) => (section.layout as Bag | undefined)?.type === 'comparison') as Bag;

      return ((comparison.layout as Bag).panes as Bag[]).map((pane) => (pane.cursor as Bag).click.sound);
    };

    it('is silent by default, in a walkthrough and in both compare panes', () => {
      expect(walkSound({})).not.toHaveProperty('sound');
      expect(paneSound({})).toEqual([undefined, undefined]);
    });

    it('takes the house sound, true or a volume', () => {
      expect(walkSound({ cursorClickSound: true }).sound).toBe(true);
      expect(walkSound({ cursorClickSound: { volume: 0.1 } }).sound).toEqual({ volume: 0.1 });
      expect(paneSound({ cursorClickSound: { volume: 0.1 } })).toEqual([{ volume: 0.1 }, { volume: 0.1 }]);
    });

    it('lets a viewport switch it on or off, both ways', () => {
      expect(walkSound({ viewCursorClickSound: 'on' }).sound).toBe(true);
      expect(walkSound({ cursorClickSound: { volume: 0.1 }, viewCursorClickSound: 'on' }).sound).toEqual({
        volume: 0.1,
      });
      expect(walkSound({ cursorClickSound: true, viewCursorClickSound: 'off' })).not.toHaveProperty('sound');
      expect(paneSound({ viewCursorClickSound: 'on' })).toEqual([true, true]);
      expect(paneSound({ cursorClickSound: true, viewCursorClickSound: 'off' })).toEqual([undefined, undefined]);
    });
  });

  it('a walkthrough with a focus and no cursor gives its layout no cursor', () => {
    const steps = [{ ...STEPS[0], focus: { x: 40, y: 40, w: 200, h: 100 } }, STEPS[1]];
    const layout = (expanded(single('evidence-walkthrough', { steps, clipSeconds: 6 })).sections as Bag[])[0]
      .layout as Bag;

    expect(Object.keys(layout)).toEqual(['type', 'source', 'trim', 'geometry', 'focus']);
  });

  // The expansion of a walkthrough with no focus anywhere, written from the partial as it was before focus existed.
  it('a walkthrough without focus expands exactly as before', () => {
    const sections = expanded(single('evidence-walkthrough', { steps: STEPS, clipSeconds: 6 })).sections as Bag[];

    expect(sections[0].type).toBe('video');
    expect(sections[0].layout).toBeUndefined();
    // Read, never a file snapshot: `-u` or a missing file must not rewrite the baseline.
    const baseline = fs.readFileSync(path.join(here, 'fixtures/evidence-baseline/walkthrough.expanded.json'), 'utf8');

    expect(`${JSON.stringify(sections, null, 2)}\n`).toBe(baseline);
  });

  it('holds the last walkthrough caption to the end of the clip', () => {
    const sections = expanded(single('evidence-walkthrough', { steps: STEPS, clipSeconds: 6 })).sections as Bag[];
    const last = captions(sections[0]).at(-1) as Bag;

    expect(opacity(last).at(-1)).toEqual({ t: 6, v: 1 });
  });

  it('counts the steps in each caption and keeps the text escaped', () => {
    const steps = [
      { at: 1, text: 'One <b>bold</b> claim' },
      { at: 3, text: 'Two' },
    ];
    const sections = expanded(single('evidence-walkthrough', { steps, clipSeconds: 6 })).sections as Bag[];
    const [first, second] = captions(sections[0]);

    expect(first.html).toContain('1/2');
    expect(second.html).toContain('2/2');
    expect(first.html).toContain('One &lt;b&gt;bold&lt;/b&gt; claim');
  });

  it('renders at most 12 captions: a thirteenth step is not drawn', () => {
    const steps = Array.from({ length: 13 }, (_, index) => ({ at: 1 + index, text: `Step number ${index + 1}` }));
    const sections = expanded(single('evidence-walkthrough', { steps, clipSeconds: 20 })).sections as Bag[];
    const layers = captions(sections[0]);

    expect(layers).toHaveLength(12);
    expect(layers.map((layer) => opacity(layer)[0].t)).toEqual(steps.slice(0, 12).map((step) => step.at));
    expect(JSON.stringify(sections[0])).not.toContain('Step number 13');
    expect(Object.keys(sections[0].cues as Bag)).toHaveLength(12);
  });

  it('draws a fifth step, the old boundary', () => {
    const steps = [...STEPS, { at: 4.5, text: 'Four' }, { at: 5, text: 'Five' }];
    const sections = expanded(single('evidence-walkthrough', { steps, clipSeconds: 6 })).sections as Bag[];

    expect(captions(sections[0])).toHaveLength(5);
    expect(sections[0].cues).toEqual({ walkthrough: 0.5, step2: 2, step3: 4, step4: 4.5, step5: 5 });
    expect(
      captions(sections[0]).map((layer) =>
        String(layer.html)
          .match(/(\d+)\/(\d+)/)
          ?.slice(1)
      )
    ).toEqual([1, 2, 3, 4, 5].map((n) => [String(n), '5']));
  });

  describe('a ten-step walkthrough', () => {
    const at = (index: number) => 1 + index * 2.5;
    const focus = (index: number) => ({ x: 10 * index, y: 20, w: 100, h: 50 });
    const steps = Array.from({ length: 10 }, (_, index) => ({
      at: at(index),
      text: `Step ${index + 1} copy`,
      focus: focus(index),
    }));
    const section = (variables: Bag = {}, variant?: string) =>
      (
        expanded(single('evidence-walkthrough', { steps, clipSeconds: 30, ...variables }, variant)).sections as Bag[]
      )[0];

    it('fades caption n in at its step and out at the next, and counts n/10', () => {
      const layers = captions(section());

      expect(layers).toHaveLength(10);
      for (const [index, layer] of layers.entries()) {
        const keys = opacity(layer);

        expect(keys[0]).toEqual({ t: at(index), v: 0 });
        expect(String(layer.html)).toContain(`<span class="n">${index + 1}/10</span>`);
        expect(String(layer.html)).toContain(`Step ${index + 1} copy`);
        expect(keys.at(-1)).toEqual(index < 9 ? { t: `cue:step${index + 2}`, v: 0 } : { t: 30, v: 1 });
      }
      expect(section().cues).toEqual({
        walkthrough: at(0),
        ...Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`step${index + 2}`, at(index + 1)])),
      });
    });

    it('carries all ten focus steps to the layout, and to a synthesized cursor', () => {
      const layout = section({ cursorSynthesize: true }).layout as Bag;

      expect(layout.focus.steps).toEqual(steps.map((step, index) => ({ at: at(index), rect: focus(index) })));
      expect(layout.cursor).toMatchObject({ synthesize: true });
      expect(layout.cursor.track).toBeUndefined();
    });

    it('lets a recorded pointer track win over the synthesized one', () => {
      const layout = section({ cursorSynthesize: true, cursor: 'raw/a.cursor.json' }).layout as Bag;

      expect(layout.cursor).toMatchObject({ track: 'raw/a.cursor.json', synthesize: true });
      expect(layout.focus.steps).toHaveLength(10);
    });

    it('widens the counter column so 10/10 fits, in every variant', () => {
      // The portrait variants set the counter above the caption at 96 px, wide enough for 10/10 already.
      for (const variant of ['landscapeCaptures', 'landscapeCapturesHouse', 'portraitCaptures', 'portrait']) {
        const wide = String(captions(section({}, variant))[0].css);
        const narrow = String(
          captions(
            (
              expanded(single('evidence-walkthrough', { steps: steps.slice(0, 9), clipSeconds: 30 }, variant))
                .sections as Bag[]
            )[0]
          )[0].css
        );
        const width = (css: string) => Number(/\.n \{ width: (\d+)px/.exec(css)?.[1]);

        expect(width(wide)).toBeGreaterThanOrEqual(width(narrow));
        expect(width(wide)).toBeGreaterThanOrEqual(76);
        if (variant.startsWith('landscape')) expect(width(wide)).toBeGreaterThan(width(narrow));
      }
    });
  });

  it.each([1, 2, 3, 4])('a %i-step walkthrough keeps its counter column', (count) => {
    const steps = STEPS.concat([{ at: 4.5, text: 'Four' }]).slice(0, count);
    const layers = captions((expanded(single('evidence-walkthrough', { steps, clipSeconds: 6 })).sections as Bag[])[0]);

    expect(layers).toHaveLength(count);
    expect(String(layers[0].css)).toMatch(/\.n \{ width: 56px/);
  });

  it.each([
    ['landscapeCaptures', 'landscape'],
    ['portraitCaptures', 'landscape'],
    ['landscapeCapturesHouse', 'landscape'],
    ['portraitCapturesHouse', 'landscape'],
    ['portrait', 'portrait'],
  ])('expands in the %s variant', (variant, orientation) => {
    const template = single('evidence-walkthrough', { steps: STEPS, clipSeconds: 6 }, variant);

    (template.global as Bag).orientation = orientation;

    const sections = expanded(template).sections as Bag[];

    expect(sections[0].type).toBe('video');
    expect(captions(sections[0])).toHaveLength(3);
  });

  it('expands the synthesis partial to one card of max(3, 1.5 + 1.2 × points) seconds', () => {
    const duration = (points: string[]): number => {
      const sections = expanded(single('evidence-synthesis', { points })).sections as Bag[];

      expect(sections).toHaveLength(1);

      return (sections[0].options as Bag).duration as number;
    };

    expect(duration(['One', 'Two'])).toBeCloseTo(3.9, 5);
    expect(duration(['One'])).toBe(3);
    expect(duration(['One', 'Two', 'Three'])).toBeCloseTo(5.1, 5);
  });

  it('numbers the points of the synthesis, one after the other, and draws at most three', () => {
    const sections = expanded(single('evidence-synthesis', { title: 'In short', points: ['A', 'B'] }))
      .sections as Bag[];
    const card = (sections[0].inputs as Bag[]).find((input) => input.name === 'card') as Bag;
    const motion = card.motion as Bag;
    const starts = ['p1', 'p2'].map((key) => (motion[key] as Bag).opacity[0].t as number);

    expect(card.html).toContain('In short');
    expect(Object.keys(motion).filter((key) => key.startsWith('p'))).toEqual(['p1', 'p2']);
    expect(starts[1] - starts[0]).toBeCloseTo(0.4, 5);
    const four = expanded(single('evidence-synthesis', { points: ['A', 'B', 'C', 'D'] })).sections as Bag[];

    expect(JSON.stringify(four[0])).not.toContain('"D"');
    expect((four[0].options as Bag).duration as number).toBeCloseTo(5.1, 5);
  });

  it('draws no caption and no step cue when the ref gives no steps', () => {
    const sections = expanded(single('evidence-walkthrough', { clipSeconds: 6 })).sections as Bag[];

    expect(captions(sections[0])).toEqual([]);
    expect(sections[0].cues ?? {}).toEqual({});
    expect(JSON.stringify(sections[0])).not.toContain('What to look at');
  });

  it('writes no before or after badge into the walkthrough meta line', () => {
    const sections = expanded(single('evidence-walkthrough', { steps: STEPS, clipSeconds: 6, headerMeta: true }))
      .sections as Bag[];
    const header = JSON.stringify(sections[0].inputs);

    expect(header).toContain(String.raw`class=\"m\"`);
    expect(header).not.toMatch(/beforeBadge|afterBadge/);
  });

  it('validates both new partials with no content (lenient)', () => {
    for (const ref of ['evidence-walkthrough', 'evidence-synthesis']) {
      const result = new BaseTemplateValidator().validateTemplate(single(ref, {}) as never);

      expect(result.errors ?? [], ref).toEqual([]);
      expect(result.success, ref).toBe(true);
    }
  });
});

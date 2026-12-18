import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile, container, loadConfig } from '@/index';
import { prepareHtmlLayer } from '@/core/html/html-layer';
import { renderPoster } from '@/services/poster-node';
import { expandSectionsSafe } from '@/core/expand-sections';
import { sectionLayoutFilters } from '@/editor/presets/layout';
import { labelFilters } from '@/editor/presets/layout-labels';
import { comparisonRects } from '@/core/layout/comparison-geometry';
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type { RenderManifest } from '@/core/determinism/manifest';
import type AbstractFFmpeg from '@/platform/ffmpeg/AbstractFFmpeg';
import { DryRunFFmpeg } from './fixtures/dry-run-ffmpeg';
import { testBuildDir } from './fixtures/build-dir';

// The two pieces of the LeClap house look that lean on less travelled engine paths, checked on real pixels:
// the callout of the label row, faded by a data-motion track keyed on the hold cues inside a partial, and the
// player bar under the poster, drawn by Satori from clip-path, gradients and percent transforms.

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(kit, file), 'utf8'));
const buildDir = testBuildDir('evidence-house-render');

/** rgb24 bytes of a w x h region of one decoded frame (or a still). */
async function region(file: string, crop: string, at?: number): Promise<Buffer> {
  const seek = at === undefined ? [] : ['-ss', String(at)];
  const args = ['-v', 'error', ...seek, '-i', file, '-vf', `format=rgb24,crop=${crop}`, '-frames:v', '1'];
  const { stdout } = await execFileAsync('ffmpeg', [...args, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
    encoding: 'buffer',
  });

  return stdout as unknown as Buffer;
}

// The strongest red-over-blue excess of a region: the before accent (rose) reads high, the grey capture and the
// dark canvas read near zero.
function rose(bytes: Buffer): number {
  let best = 0;

  for (let at = 0; at + 2 < bytes.length; at += 3) best = Math.max(best, bytes[at] - bytes[at + 2]);

  return best;
}

beforeAll(() => fs.promises.mkdir(buildDir, { recursive: true }));
afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

describe('evidence house: the label-row callout', () => {
  it('fades in after the hold starts and is gone when the hold lets go', async () => {
    const captures = { before: path.join(buildDir, 'before.mp4'), after: path.join(buildDir, 'after.mp4') };
    const grey = ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x808080:size=1024x768:rate=30', '-t', '3'];

    await Promise.all(
      Object.values(captures).map((file) => execFileAsync('ffmpeg', [...grey, '-pix_fmt', 'yuv420p', file]))
    );

    const template = {
      partials: [{ id: 'evidence-comparison', ...read('partials/evidence-comparison.json') }],
      global: { orientation: 'landscape', musicEnabled: false, fps: 30, theme: { colors: { accent: '#f96f99' } } },
      sections: [
        {
          type: 'partial',
          ref: 'evidence-comparison',
          variables: {
            beforeSource: 'before',
            afterSource: 'after',
            duration: 2.5,
            holdAt: 1,
            holdFor: 1.5,
            labelPosition: 'row',
            beforeCalloutText: 'Only the count moves',
            afterCalloutText: null,
            header: false,
          },
        },
      ],
    };
    const config = { buildDir, assetsDir: path.join(kit, 'library'), currentLocale: 'en', userVideoPaths: captures };
    const output = (await compile(
      config as unknown as ProjectConfig,
      template as unknown as TemplateDescriptor
    )) as string;

    expect(output).not.toBeNull();

    // The callout sits at the right end of the before row (32:100, 592x36).
    const callout = '200:30:420:103';
    // The hold is 1 s to 2.5 s: in after 0.15 s over 0.2 s, out over the last 0.2 s.
    const [before, early, held, late, after] = await Promise.all(
      [0.9, 1.1, 1.8, 2.47, 2.7].map((at) => region(output, callout, at).then(rose))
    );

    expect(before).toBeLessThan(20);
    expect(early).toBeLessThan(held / 2);
    expect(held).toBeGreaterThan(80);
    expect(late).toBeLessThan(held);
    expect(after).toBeLessThan(20);
  }, 300_000);
});

describe('evidence house: the label row follows the panes', () => {
  it('sits on the panes the geometry moves, badge and description alike', async () => {
    const dir = path.join(buildDir, 'moved');
    const captures = { before: path.join(dir, 'before.mp4'), after: path.join(dir, 'after.mp4') };
    const grey = ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x808080:size=1024x768:rate=30', '-t', '2'];

    await fs.promises.mkdir(dir, { recursive: true });
    await Promise.all(
      Object.values(captures).map((file) => execFileAsync('ffmpeg', [...grey, '-pix_fmt', 'yuv420p', file]))
    );

    const template = {
      partials: [{ id: 'evidence-comparison', ...read('partials/evidence-comparison.json') }],
      global: { orientation: 'landscape', musicEnabled: false, fps: 10, theme: { colors: { accent: '#f96f99' } } },
      sections: [
        {
          type: 'partial',
          ref: 'evidence-comparison',
          variables: {
            beforeSource: 'before',
            afterSource: 'after',
            duration: 1,
            holdFor: null,
            labelPosition: 'row',
            header: false,
            padding: 64,
            gap: 48,
            top: 200,
            bottom: 160,
            beforeDescription: 'Moved with the pane',
          },
        },
      ],
    };
    const config = {
      buildDir: dir,
      assetsDir: path.join(kit, 'library'),
      currentLocale: 'en',
      userVideoPaths: captures,
    };
    const output = (await compile(
      config as unknown as ProjectConfig,
      template as unknown as TemplateDescriptor
    )) as string;

    expect(output).not.toBeNull();

    // Panes 552 x 360 at x 64, y 200: the badge row is 148 to 184, the description starts 11 px under 560.
    const [movedBadge, oldBadge, movedDesc] = await Promise.all([
      region(output, '80:30:70:152', 0.5),
      region(output, '80:30:36:102', 0.5),
      region(output, '200:24:64:572', 0.5),
    ]);
    const bright = (bytes: Buffer) => Math.max(...bytes.filter((_, at) => at % 3 === 1));

    expect(rose(movedBadge)).toBeGreaterThan(80);
    expect(rose(oldBadge)).toBeLessThan(20);
    expect(bright(movedDesc)).toBeGreaterThan(90);
  }, 300_000);
});

describe('evidence house: a wipe viewport', () => {
  it('compiles one pane with the after label', () => {
    const comparison = { ...read('partials/evidence-comparison.json') };
    const result = expandSectionsSafe({
      partials: [{ id: 'evidence-comparison', ...comparison }],
      global: { orientation: 'landscape', musicEnabled: false, fps: 30 },
      sections: [
        {
          type: 'partial',
          ref: 'evidence-comparison',
          variables: {
            reveal: 'wipe',
            beforeChip: 'Slow',
            afterChip: 'Fast',
            beforeBadge: 'Before',
            afterBadge: 'After',
          },
        },
      ],
    });

    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

    const section = (result.data as { sections: unknown[] }).sections[0];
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
        has: () => true,
      },
    };
    type Node = { type?: string; value?: string; values?: unknown; graph?: Array<{ filters: Node[] }> };
    const flat = (filters: Node[]): Node[] =>
      filters.flatMap((f) => (f.graph ? f.graph.flatMap((c) => flat(c.filters)) : [f]));
    const filters = flat(sectionLayoutFilters(section as never, ctx as never) as Node[]);
    const args = (type: string) =>
      filters.filter((f) => f.type === type).map((f) => f.value ?? JSON.stringify(f.values));

    expect(args('overlay').filter((v) => /^\d+:\d+:eof_action=repeat$/.test(v))).toHaveLength(1);
    expect(args('crop').some((v) => v.includes("x='2*floor"))).toBe(true);
  });

  // The house shell defaults its labels to the row: on a wipe the row would sit above the shared pane with the after
  // copy only, so the wipe falls back to the html pane pills, before at the left and after mirrored to the right edge,
  // and the layout draws no drawtext pill.
  it.each<[string, Record<string, unknown>]>([
    ['row', { labelPosition: 'row' }],
    ['caption', { labelPosition: 'caption' }],
    ['column', { labelPosition: 'column', columnSide: 'right' }],
  ])('labels a wipe with the pane pills whatever labelPosition (%s)', (name, labels) => {
    const comparison = { ...read('partials/evidence-comparison.json') };
    const variant = name === 'column' ? { variant: 'portraitCaptures' } : {};
    const result = expandSectionsSafe({
      partials: [{ id: 'evidence-comparison', ...comparison }],
      global: { orientation: 'landscape', musicEnabled: false, fps: 30 },
      sections: [
        {
          type: 'partial',
          ref: 'evidence-comparison',
          ...variant,
          variables: { reveal: 'wipe', beforeBadge: 'Before', afterBadge: 'After', ...labels },
        },
      ],
    });

    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

    const section = (result.data as { sections: Array<Record<string, any>> }).sections[0];
    const names = (section.inputs as Array<{ name?: string }>).map((input) => input.name ?? '');
    const layout = ComparisonLayoutSchema.parse(section.layout);
    const frame = { w: 1280, h: 720 };
    const rects = comparisonRects(layout, frame, layout.orientation === 'portrait' ? 'portrait' : 'landscape');
    const boxes = labelFilters(layout, rects, {
      width: 1280,
      height: 720,
      fps: 30,
      duration: 6,
      self: 'cmp',
      sections: [],
      input: (key: string) => `input:${key}`,
      color: (c: string) => c,
      font: () => '/f/Rubik.ttf',
    } as never)
      .filter((f) => f.type === 'drawbox')
      .map((f) => f.values as Record<string, unknown>);
    const pill = (name: string) => (section.inputs as Array<Record<string, any>>).find((input) => input.name === name);

    for (const element of ['_row', '_label', '_column']) {
      expect(names.filter((n) => n.endsWith(element))).toEqual([]);
    }
    expect(layout.panes.map((pane) => pane.label)).toEqual([undefined, undefined]);
    expect(boxes).toEqual([]);
    expect(pill('before_pill')?.html).toContain('>Before</span>');
    expect(pill('after_pill')?.html).toContain('>After</span>');
    expect(pill('before_pill')?.options.position).toBe(`${rects[0].x}:${rects[0].y - 16 - 36}`);
    expect(pill('after_pill')?.options.position).toBe(pill('before_pill')?.options.position);
    expect(pill('after_pill')).toMatchObject({ width: rects[1].w });
    expect(pill('before_pill')?.css).not.toContain('row-reverse');
    expect(pill('after_pill')?.css).toContain('.pl { flex-direction: row-reverse }');
  });
});

// The poster bar a shell's scope gives for these values, its scopes filled as a render fills them (the player rule
// names theme.hairline): the player is one implementation in every shell.
function posterFooter(shell: string, values: Record<string, unknown> = {}) {
  const { global } = read(`templates/evidence/${shell}.json`) as { global: Record<string, unknown> };
  const expansion = expandSectionsSafe({ global, sections: [] }, values);

  if (!expansion.ok) throw new Error(`${expansion.error.code}: ${expansion.error.message}`);

  return (expansion.data as { global: { poster: { footer: Record<string, unknown> } } }).global.poster.footer;
}

async function greyClip(): Promise<string> {
  const video = path.join(buildDir, 'clip.mp4');
  const lavfi = ['-f', 'lavfi', '-i', 'color=c=0x202020:size=1280x720:rate=30', '-t', '4'];

  await execFileAsync('ffmpeg', ['-v', 'error', '-y', ...lavfi, '-pix_fmt', 'yuv420p', video]);

  return video;
}

describe('evidence: the player bar of the plain shells, drawn from the theme tokens', () => {
  it('draws a solid disc, the played track and DOWNLOAD MP4 in the accent token, with no sprocket', async () => {
    const footer = posterFooter('evidence', { poster: { style: 'player' } });
    const theme = read('templates/evidence/evidence.json').global.theme;
    const descriptor = { global: { orientation: 'landscape', theme, poster: { footer } }, sections: [] };
    const out = path.join(buildDir, 'plain.webp');

    expect(String(footer.html)).toContain('DOWNLOAD MP4');
    expect(String(footer.css)).not.toContain('{{');

    await renderPoster(await greyClip(), descriptor as unknown as TemplateDescriptor, { at: 2, out });

    const disc = await region(out, '56:1:24:764');
    const track = await region(out, '490:1:560:764');
    const holes = await region(out, '15:1:560:752');
    // accent2 #0970e6 on both disc edges (solid), the white triangle in the middle.
    expect(disc[3 * 4 + 2]).toBeGreaterThan(200);
    expect(disc[3 * 4]).toBeLessThan(40);
    expect(disc[3 * 50 + 2]).toBeGreaterThan(200);
    expect(disc[3 * 30]).toBeGreaterThan(220);
    // Played (blue) up to the playhead at 2 s of 4 s, the hairline after it; no sprocket above the track.
    expect(track[3 * 100 + 2] - track[3 * 100]).toBeGreaterThan(150);
    expect(track[3 * 400]).toBeGreaterThan(200);
    expect(Math.abs(holes[3] - holes[3 * 10])).toBeLessThan(6);
  }, 120_000);
});

describe('evidence house: the poster player bar', () => {
  const footer = posterFooter('evidence-house') as { html: string; css: string };

  it('uses only what the html layer supports', () => {
    const prepared = prepareHtmlLayer({ html: footer.html, css: footer.css, width: 1280, height: 88 }, 'Rubik');

    expect(prepared.findings).toEqual([]);
    expect(prepared.unknownFonts).toEqual([]);
  });

  it('draws the play button, the sprockets and the playhead where the poster stands', async () => {
    const video = await greyClip();
    const descriptor = {
      global: { orientation: 'landscape', poster: { footer } },
      sections: [],
    };
    const out = path.join(buildDir, 'clip.webp');

    await renderPoster(video, descriptor as unknown as TemplateDescriptor, { at: 2, out });

    // The bar is the 88 px under the frame; the track runs from x 560 to 1050, the playhead at 2 s of 4 s.
    const track = await region(out, '490:1:560:765');
    const bright = [...Array(490).keys()].filter((x) => track[x * 3] > 200 && track[x * 3 + 1] > 200);
    const disc = await region(out, '56:1:24:764');
    const holes = await region(out, '15:1:560:752');

    expect(bright.length).toBeGreaterThan(0);
    expect(Math.abs(bright[0] - 245)).toBeLessThanOrEqual(4);
    // The disc: lavender at its left edge, the dark triangle inside, pink towards its right edge.
    expect(disc[3 * 4 + 2]).toBeGreaterThan(180);
    expect(disc[3 * 20]).toBeLessThan(60);
    expect(disc[3 * 50]).toBeGreaterThan(200);
    // A sprocket (5 px of divider grey), then the gap.
    expect(holes[3]).toBeGreaterThan(holes[3 * 10] + 20);
  }, 120_000);
});

// The viewport branches of the packaged shells: a compare viewport keeps the comparison, a walkthrough viewport
// takes the walkthrough partial, and the synthesis card exists only when the content gives one. Expansion only.
type Bag = Record<string, any>;

const BRANCH_PARTIALS = [
  'evidence-cards',
  'evidence-comparison',
  'evidence-walkthrough',
  'evidence-synthesis',
  'logo-bumper',
];

function expandShell(content: Bag, shell = 'evidence-house', project: Bag = { name: 'Shop' }): Bag {
  const descriptor = read(`templates/evidence/${shell}.json`);
  const partials = BRANCH_PARTIALS.map((id) => ({ id, ...read(`partials/${id}.json`) }));
  const result = expandSectionsSafe({ ...descriptor, partials }, content, { project });

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  return result.data as Bag;
}

const COMPARE_VIEWPORT: Bag = {
  name: 'desktop',
  width: 640,
  height: 480,
  clipSeconds: 3,
  freeze: { at: 1 },
  sides: [
    { capture: 'before', pane: { title: 'Before' } },
    { capture: 'after', pane: { title: 'After' } },
  ],
};
const WALK_VIEWPORT: Bag = {
  name: 'tour',
  mode: 'walkthrough',
  width: 640,
  height: 480,
  clipSeconds: 6,
  steps: [
    { at: 1, text: 'Open the cart' },
    { at: 3, text: 'Pick a size' },
    { at: 5, text: 'Check out' },
  ],
  sides: [{ capture: 'tour', pane: { title: 'Tour' } }],
};
const BRANCH_CONTENT: Bag = { ticket: 'SHOP-1', summary: 'Add to cart opens the cart' };
const sectionsOf = (descriptor: Bag): Bag[] => descriptor.sections as Bag[];
const isComparison = (entry: Bag): boolean => entry.layout?.type === 'comparison';
const isWalkthrough = (entry: Bag): boolean => entry.cues?.walkthrough !== undefined;

describe('evidence shells: the walkthrough and synthesis branches', () => {
  it('expands a walkthrough viewport to the walkthrough section and no comparison', () => {
    for (const shell of ['evidence', 'evidence-dark', 'evidence-house']) {
      const sections = sectionsOf(expandShell({ ...BRANCH_CONTENT, viewports: [WALK_VIEWPORT] }, shell));
      const walk = sections.filter(isWalkthrough);

      expect(sections.filter(isComparison), shell).toHaveLength(0);
      expect(walk, shell).toHaveLength(1);
      expect(walk[0].options.videoUrl).toBe('tour');
      expect(walk[0].options.duration).toBe(6);
      expect(walk[0].cues.walkthrough).toBe(1);
    }
  });

  it('mixes a compare and a walkthrough viewport in one video, in order', () => {
    const sections = sectionsOf(expandShell({ ...BRANCH_CONTENT, viewports: [COMPARE_VIEWPORT, WALK_VIEWPORT] }));
    const kindOf = (entry: Bag): string[] => {
      if (isComparison(entry)) return ['compare'];

      return isWalkthrough(entry) ? ['walk'] : [];
    };
    const kinds = sections.flatMap(kindOf);

    expect(kinds).toEqual(['compare', 'walk']);
  });

  it('adds the synthesis card before the outro only when synthesis is given', () => {
    const viewports = [COMPARE_VIEWPORT];
    const without = sectionsOf(expandShell({ ...BRANCH_CONTENT, viewports }));
    const given = sectionsOf(
      expandShell({ ...BRANCH_CONTENT, viewports, synthesis: { title: 'In short', points: ['One', 'Two'] } })
    );
    const at = (list: Bag[]) => list.findIndex((entry) => String(entry.name).includes('synthesis'));

    expect(at(without)).toBe(-1);
    expect(given.length).toBe(without.length + 1);
    expect(given.at(at(given) + 1)?.name).toBe(without.at(-1)?.name);
  });

  // The synthesis card fades into the outro card: one frame (left edge and width) and no camera on either, so the
  // fade never reads as a zoom.
  it.each(['evidence', 'evidence-dark', 'evidence-house'])(
    '%s gives the synthesis and the outro card one frame, and moves neither',
    (shell) => {
      const sections = sectionsOf(
        expandShell(
          { ...BRANCH_CONTENT, viewports: [COMPARE_VIEWPORT], synthesis: { title: 'In short', points: ['One'] } },
          shell
        )
      );
      const named = (part: string): Bag => sections.find((entry) => String(entry.name).endsWith(part)) as Bag;
      const frame = (section: Bag): number[] => {
        const card = (section.inputs as Bag[]).find((input) => input.name === 'card') as Bag;

        return [Number(String(card.options.position).split(':')[0]), card.width];
      };

      expect(frame(named('evidence_synthesis'))).toEqual([160, 960]);
      expect(frame(named('evidence_outro'))).toEqual([160, 960]);
      expect(named('evidence_synthesis')).not.toHaveProperty('camera');
      expect(named('evidence_outro')).not.toHaveProperty('camera');
    }
  );

  it.each(['evidence', 'evidence-dark', 'evidence-house'])(
    '%s draws the before and after legend only when some viewport compares',
    (shell) => {
      const legend = (viewports: Bag[]): boolean => {
        const sections = sectionsOf(expandShell({ ...BRANCH_CONTENT, viewports }, shell));
        const intro = sections.find((entry) => String(entry.name).includes('intro'));

        return JSON.stringify(intro).includes('Merge base');
      };

      expect(legend([COMPARE_VIEWPORT])).toBe(true);
      expect(legend([WALK_VIEWPORT])).toBe(false);
      expect(legend([WALK_VIEWPORT, { ...WALK_VIEWPORT, name: 'tour2' }])).toBe(false);
      expect(legend([WALK_VIEWPORT, COMPARE_VIEWPORT])).toBe(true);
      expect(legend([COMPARE_VIEWPORT, WALK_VIEWPORT])).toBe(true);
    }
  );

  it.each(['evidence', 'evidence-dark', 'evidence-house'])(
    '%s leaves the rule and the empty rows out of the intro when nothing compares',
    (shell) => {
      const intro = (viewports: Bag[]): string => {
        const sections = sectionsOf(expandShell({ ...BRANCH_CONTENT, viewports }, shell));

        return JSON.stringify(sections.find((entry) => String(entry.name).includes('intro')));
      };
      // The card style writes the rows into its html; the kinetic one draws two fields and wipes a rule above them.
      const scaffold = /class=\\"rows\\"|"name":"(before|after)_field"/;
      const panels = (text: string): number => (text.match(/"type":"panel"/g) ?? []).length;
      const compared = intro([COMPARE_VIEWPORT]);
      const walked = intro([WALK_VIEWPORT]);

      expect(compared).toMatch(scaffold);
      expect(walked).not.toMatch(scaffold);
      expect(panels(walked)).toBe(Math.max(0, panels(compared) - 1));
    }
  );

  it('does not ask a walkthrough side for a pane title', () => {
    const { pane: _pane, ...bare } = WALK_VIEWPORT.sides[0];

    expect(() => expandShell({ ...BRANCH_CONTENT, viewports: [{ ...WALK_VIEWPORT, sides: [bare] }] })).not.toThrow();
  });
});

// Per-step focus (issue #243 Part B): a walkthrough whose steps name a focus region renders the `walkthrough`
// layout with a highlight box on each region; one without any focus compiles to the very command it compiled to
// before focus existed (the baseline was written from the kit and engine of that time). Dry run: no FFmpeg runs, the
// probe reports a 640x480 capture.
describe('evidence house: a walkthrough with a step focus', () => {
  const dryDir = testBuildDir('evidence-house-focus');
  const tour = path.join(dryDir, 'tour.mp4');
  let realAdapter: AbstractFFmpeg;

  beforeAll(async () => {
    fs.mkdirSync(dryDir, { recursive: true });
    fs.writeFileSync(tour, '');
    await loadConfig(path.join(dryDir, 'none.json')).catch(() => undefined);
    realAdapter = container.resolve<AbstractFFmpeg>('ffmpegAdapter');
    container.registerInstance(
      'ffmpegAdapter',
      new DryRunFFmpeg({ duration: 8, videoCodec: 'h264', audioCodec: null, sampleRate: null, width: 640, height: 480 })
    );
  });

  afterAll(async () => {
    container.registerInstance('ffmpegAdapter', realAdapter);
    await fs.promises.rm(dryDir, { recursive: true, force: true });
  });

  // The walkthrough section of the house shell, compiled alone; the build directory is normalized out. The capture
  // is bound under its own path, so the layout probes it.
  async function walkCommands(viewport: Bag, project?: Bag): Promise<string> {
    const expanded = expandShell({ ...BRANCH_CONTENT, viewports: [viewport] }, 'evidence-house', project);
    const { fields: _fields, scopes: _scopes, cover: _cover, ...global } = expanded.global as Bag;
    const descriptor = {
      ...expanded,
      global: { ...global, musicEnabled: false },
      sections: sectionsOf(expanded).filter(isWalkthrough),
    };
    const config = {
      buildDir: dryDir,
      assetsDir: path.join(kit, 'library'),
      currentLocale: 'en',
      userVideoPaths: { [tour]: tour },
      audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
      videoConfig: { orientation: 'landscape', scale: '1280:720' },
    } as unknown as ProjectConfig;
    let manifest: RenderManifest | undefined;
    let failure: Error | undefined;
    const output = await compile(config, descriptor as unknown as TemplateDescriptor, {
      onManifest: (m) => (manifest = m),
      onError: (e) => (failure = e),
    });

    expect(failure).toBeUndefined();
    expect(output).not.toBeNull();

    return `${(manifest as RenderManifest).graph.commands.join('\n').split(dryDir).join('<build>')}\n`;
  }

  const FOCUS = { x: 40, y: 40, w: 200, h: 100 };
  const focused: Bag = {
    ...WALK_VIEWPORT,
    sides: [{ capture: tour }],
    steps: [
      { at: 1, text: 'Open the cart', focus: FOCUS },
      { at: 3, text: 'Pick a size' },
      { at: 5, text: 'Check out', focus: { x: 300, y: 200, w: 220, h: 160 } },
    ],
  };
  const unfocused: Bag = {
    ...focused,
    steps: (focused.steps as Bag[]).map(({ focus: _focus, ...step }) => step),
  };

  it('compiles the layout with highlight boxes', async () => {
    // The style the test is named for; the default is the spotlight.
    const commands = await walkCommands(focused, { name: 'Shop', evidence: { motion: { focus: 'highlight' } } });

    expect(commands).toContain('[wlk_c][wlk_p]overlay=32:152,drawbox=');
    // The ring's top stroke, 3 px thick, held from the step's settle to the next step.
    expect(commands).toMatch(/drawbox=[^,;]*h=3:[^,;]*t=fill:enable='gte\(t,1\.3\)\*lt\(t,3\)'/);
    expect(commands).not.toContain('$color');
  }, 120_000);

  it('compiles the house spotlight in the rounded look: a drained backdrop through a mask, and no veils', async () => {
    const commands = await walkCommands(focused, { name: 'Shop' });

    expect(commands).toContain('lutyuv=y=val*0.7');
    expect(commands).toContain('alphamerge');
    expect(commands).toContain('zoompan=');
    expect(commands).toContain('[wlk_c][wlk_f]overlay=32:152');
    expect(commands).not.toContain('drawbox=');
  }, 120_000);

  it('takes the look and its keys from evidence.motion.spotlight', async () => {
    const classic = await walkCommands(focused, {
      name: 'Shop',
      evidence: { motion: { spotlight: { look: 'classic' } } },
    });
    const ring = await walkCommands(focused, {
      name: 'Shop',
      evidence: { motion: { spotlight: { look: 'ring', dim: 0.4, ring: { color: '#ff8800' } } } },
    });

    expect(classic).toContain('[wlk_c][wlk_p]overlay=32:152,drawbox=');
    expect(classic).not.toContain('lutyuv');
    expect(ring).toContain('lutyuv=y=val*0.6');
    const house = await walkCommands(focused, { name: 'Shop', evidence: { motion: { spotlight: { look: 'ring' } } } });
    const colours = (commands: string) => new Set(commands.match(/color=c=[^:]*/g));

    // The ring's own colour, as the house theme resolves it, in place of the brand's.
    expect(colours(ring)).not.toEqual(colours(house));
  }, 120_000);

  it('compiles the zoom style to a camera on the capture, with no marks', async () => {
    const commands = await walkCommands(focused, { name: 'Shop', evidence: { motion: { focus: 'zoom' } } });

    expect(commands).toContain('zoompan=');
    expect(commands).toContain('[wlk_c][wlk_p]overlay=32:152[');
  }, 120_000);

  it('compiles a walkthrough without focus to the video section it compiled to before', async () => {
    // Read, never a file snapshot: `-u` or a missing file must not rewrite the baseline.
    const baseline = fs.readFileSync(
      path.join(here, 'fixtures/evidence-baseline/walkthrough-no-focus.commands.txt'),
      'utf8'
    );

    expect(await walkCommands(unfocused)).toBe(baseline);
  }, 120_000);
});

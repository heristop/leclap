import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type * as Engine from 'ffmpeg-video-composer';

// snapshot, compare, timeline and validate read the project as render does: the packaged template by id, the
// project file's fonts, brand and evidence block. The engine runs for real, but the two calls that render.
const engine = vi.hoisted(() => ({ snapshots: vi.fn(), compare: vi.fn() }));

vi.mock('ffmpeg-video-composer', async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  renderSnapshots: engine.snapshots,
  compareSnapshots: engine.compare,
}));

const { compare } = await import('../src/commands/compare');
const { snapshot } = await import('../src/commands/snapshot');
const { timeline } = await import('../src/commands/timeline');
const { validate } = await import('../src/commands/validate');

const here = path.dirname(fileURLToPath(import.meta.url));
const FONT = path.resolve(here, '../../ffmpeg-video-composer/tests/fixtures/fonts/Righteous.ttf');

const CONFIG = {
  fonts: 'fonts',
  viewports: [{ name: 'desktop', width: 1280, height: 800 }],
  evidence: {
    fonts: [{ family: 'Brand', src: 'Righteous.ttf', weight: 400 }],
    theme: { displayFont: 'Brand', bodyFont: 'Brand', monoFont: 'Brand', labelFont: 'Brand' },
  },
};

const CONTENT = {
  ticket: 'SHOP-482',
  summary: 'Add to cart is now a button that opens the cart',
  viewports: [
    {
      name: 'desktop',
      sides: [
        { capture: 'raw/before.webm', pane: { title: 'A link nobody sees' } },
        { capture: 'raw/after.webm', pane: { title: 'One obvious button' } },
      ],
    },
  ],
};

const EMPTY = { frames: [], sheets: [], sheet: { path: 'grid.png', width: 1, height: 1 } };

describe('the project as render reads it', () => {
  let tmp: string;
  let out: string[];
  let previousCwd: string;
  let previousExitCode: typeof process.exitCode;

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'project-template-')));
    await fs.mkdir(path.join(tmp, 'raw'));
    await fs.mkdir(path.join(tmp, 'fonts'));
    await fs.copyFile(FONT, path.join(tmp, 'fonts', 'Righteous.ttf'));
    // A webm header: the CLI checks that a capture is a video by its first bytes before binding it.
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    await Promise.all(['before', 'after'].map((side) => fs.writeFile(path.join(tmp, 'raw', `${side}.webm`), webm)));
    await fs.writeFile(path.join(tmp, 'leclap.config.json'), JSON.stringify(CONFIG));
    await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify(CONTENT));
    previousCwd = process.cwd();
    process.chdir(tmp);
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    out = [];
    engine.snapshots.mockReset().mockResolvedValue(EMPTY);
    engine.compare.mockReset().mockResolvedValue(EMPTY);
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out.push(String(chunk));

      return true;
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    process.exitCode = previousExitCode;
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const json = () => JSON.parse(out.join('')) as Record<string, any>;

  it('timeline: times the packaged template with the content and the project', async () => {
    await timeline.run?.({ args: { template: 'evidence', json: true, content: 'content.json' }, rawArgs: [] } as never);

    const result = json();

    expect(result.error).toBeUndefined();
    expect(result.sections.map((section: { name: string }) => section.name)).toContain('compare_desktop');
    expect(process.exitCode).toBeUndefined();
  });

  it('validate: measures the comparison labels in the font of the project file', async () => {
    const overflowing = {
      ...CONTENT,
      sides: { before: { chip: 'A chip far too long to sit beside its badge' } },
      labels: { chipSize: 40 },
    };

    await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify(overflowing));
    await validate.run?.({ args: { template: 'evidence', json: true, content: 'content.json' }, rawArgs: [] } as never);

    const result = json();
    const codes = [...(result.errors ?? []), ...(result.warnings ?? [])].map(
      (finding: { code: string }) => finding.code
    );

    // The evidence pane chip is an HTML layer: its copy fit is html_text_overflow, measured like the label was.
    expect(codes).not.toContain('label_unmeasured');
    expect(codes).toContain('html_text_overflow');
  });

  it('validate: opens the font files the project declares, as render would', async () => {
    const missing = { ...CONFIG, evidence: { ...CONFIG.evidence, fonts: [{ family: 'Brand', src: 'Missing.ttf' }] } };

    await fs.writeFile(path.join(tmp, 'leclap.config.json'), JSON.stringify(missing));
    await validate.run?.({ args: { template: 'evidence', json: true, content: 'content.json' }, rawArgs: [] } as never);

    const result = json();

    expect(result.success).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'font_not_found', path: 'global.fonts[0].src' })])
    );
  });

  it('validate: warns, naming the character and the font, when the project font cannot draw the copy', async () => {
    await fs.writeFile(
      path.join(tmp, 'content.json'),
      JSON.stringify({ ...CONTENT, ticket: 'SHOP → 482', labels: { size: 16 } })
    );
    await validate.run?.({ args: { template: 'evidence', json: true, content: 'content.json' }, rawArgs: [] } as never);

    const result = json();
    const gaps = (result.warnings ?? []).filter((w: { code: string }) => w.code === 'glyph_missing');

    expect(result.errors).toBeUndefined();
    expect(gaps.length).toBeGreaterThan(0);
    expect(gaps[0].message).toContain('"→"');
    expect(gaps[0].message).toContain('Brand');
  });

  it('render: prints the same advisory and goes on', async () => {
    const { checkCopy, printAdvisories } = await import('../src/render-fit');
    const { resolveTemplateRef } = await import('../src/template-ref');
    const { template } = await resolveTemplateRef('evidence', tmp);
    const lines: string[] = [];
    const config = {
      fields: { ...CONTENT, ticket: 'SHOP → 482', labels: { size: 16 } },
      project: { evidence: CONFIG.evidence, viewports: CONFIG.viewports },
      fontDirs: [path.join(tmp, 'fonts')],
    };

    const gaps = await checkCopy(template, config as never);
    printAdvisories(gaps, (line) => lines.push(line));

    expect(gaps.map((gap) => gap.code)).toContain('glyph_missing');
    expect(lines.join('')).toContain('"→"');
  });

  it('snapshot: renders with the font dirs of the project file', async () => {
    await snapshot.run?.({ args: { template: 'evidence', json: true, content: 'content.json' }, rawArgs: [] } as never);

    expect(engine.snapshots).toHaveBeenCalledTimes(1);
    const [descriptor, options] = engine.snapshots.mock.calls[0];

    expect(descriptor.meta.name).toBe('Evidence');
    expect(options.fontDirs).toContain(path.join(tmp, 'fonts'));
    expect(options.project.evidence.fonts).toEqual(CONFIG.evidence.fonts);
  });

  it('compare: renders every variant with the font dirs of the project file', async () => {
    await compare.run?.({
      args: { template: 'evidence', _: ['evidence', 'evidence-dark'], json: true, content: 'content.json' },
      rawArgs: [],
    } as never);

    expect(engine.compare).toHaveBeenCalledTimes(1);
    const [variants, options] = engine.compare.mock.calls[0];

    expect(variants.map((variant: { label: string }) => variant.label)).toEqual(['evidence', 'evidence-dark']);
    expect(options.fontDirs).toContain(path.join(tmp, 'fonts'));
  });
});

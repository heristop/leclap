import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import { expandSectionsSafe } from '@/core/expand-sections';
import { comparisonColumns, comparisonOrientation, comparisonRects } from '@/core/layout/comparison-geometry';
import type { QcReport } from '@/core/determinism';
import type { ComparisonLayout } from '@/schemas/layout.schemas';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';
import { frameCount } from './fixtures/pixel-compare';

// The desktop-and-phone look of one video: a 1024 x 768 desktop viewport (the label row) then a 360 x 780 phone
// viewport (a column at the right of each phone, a heavy ring in the foreground colour, rounded panes) with the portrait
// layout keys of `layout.portrait`. The fixture is a project file and a content file (tests/fixtures/evidence-phone/);
// the captures are lavfi `testsrc2` clips made here.
//
// Duration, by the guide's formula (docs/evidence-video.md#duration), 30 fps, a 0.5 s fade at every boundary:
//   intro 2 + desktop (clip 7.2 + hold 2.4) + phone (clip 7.12 + hold 2.4) + outro 1.5 - 0.5 x (4 sections - 1)
//   = 2 + 9.6 + 9.52 + 1.5 - 1.5 = 21.12 s
// (the video this look comes from ran 21.07 s: its 0.45 s push between the viewports counted as a 0.5 s fade).

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');
const fixture = path.join(here, 'fixtures/evidence-phone');
const baselineFile = path.join(here, 'fixtures/evidence-baseline/evidence.phone.expanded.json');
const buildDir = testBuildDir('evidence-phone-render');
const FRAME = { w: 1280, h: 720 };

type Bag = Record<string, any>;

const json = (file: string): Bag => JSON.parse(fs.readFileSync(file, 'utf8'));
const partials = (): Bag[] =>
  ['evidence-cards', 'evidence-comparison', 'logo-bumper'].map((id) => ({
    id,
    ...json(path.join(kit, 'partials', `${id}.json`)),
  }));

// The shell expanded with the fixture's content and project file, as the baselines of the other looks are written.
function expandFixture(): Bag {
  const descriptor = json(path.join(kit, 'templates/evidence/evidence.json'));
  const project = { evidence: json(path.join(fixture, 'leclap.config.json')).evidence };
  const result = expandSectionsSafe({ ...descriptor, partials: partials() }, json(path.join(fixture, 'content.json')), {
    project,
  });

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  const { partials: _partials, global, ...rest } = result.data as Bag;
  const { fields: _fields, scopes: _scopes, ...kept } = global as Bag;

  return { ...rest, global: kept };
}

const flat = (section: Bag): Bag[] => (section.sections ? section.sections.flatMap(flat) : [section]);
const sectionOf = (expanded: Bag, name: string): Bag =>
  (expanded.sections as Bag[]).flatMap(flat).find((section) => section.name === name) as Bag;
const layerOf = (section: Bag, name: string): Bag | undefined =>
  (section.inputs as Bag[]).find((input) => input.name === name);

function layoutOf(section: Bag): { layout: ComparisonLayout; orientation: 'landscape' | 'portrait' } {
  const layout = section.layout as ComparisonLayout;
  const sizes = layout.panes.map((pane) => (pane.size === undefined ? null : { w: pane.size[0], h: pane.size[1] }));

  return { layout, orientation: comparisonOrientation(layout, sizes, FRAME) };
}

function paneRectsOf(expanded: Bag, name: string) {
  const { layout, orientation } = layoutOf(sectionOf(expanded, name));

  return comparisonRects(layout, FRAME, orientation);
}

function columnRectsOf(expanded: Bag, name: string) {
  const section = sectionOf(expanded, name);
  const { layout, orientation } = layoutOf(section);

  return (comparisonColumns(layout, FRAME, orientation) ?? []).map((column, side) => ({
    ...column,
    y: Number(String(layerOf(section, side === 0 ? 'before_column' : 'after_column')?.options.position).split(':')[1]),
  }));
}

// The leading of the description, read from the css of the layer that draws it.
function descLeadingOf(expanded: Bag, name: string): number {
  const css = String(layerOf(sectionOf(expanded, name), 'before_column')?.css);

  return Number(/\.desc \{[^}]*line-height: (\d+)px/.exec(css)?.[1]);
}

const labelLayoutOf = (expanded: Bag, name: string): 'row' | 'column' | 'pane' => {
  const section = sectionOf(expanded, name);

  if (layerOf(section, 'before_row')) return 'row';

  return layerOf(section, 'before_column') ? 'column' : 'pane';
};

if (process.env.WRITE_EVIDENCE_BASELINE === '1' && !fs.existsSync(baselineFile)) {
  fs.writeFileSync(baselineFile, `${JSON.stringify(expandFixture(), null, 2)}\n`);
}

describe('evidence: the desktop and phone look', () => {
  it('lays the phone viewport out like the video it comes from', () => {
    const expanded = expandFixture();

    expect(paneRectsOf(expanded, 'compare_mobile')).toEqual([
      { x: 32, y: 120, w: 252, h: 546 },
      { x: 656, y: 120, w: 252, h: 546 },
    ]);
    expect(columnRectsOf(expanded, 'compare_mobile').map((rect) => rect.x)).toEqual([316, 940]);
    expect(columnRectsOf(expanded, 'compare_mobile').map((rect) => rect.w)).toEqual([308, 308]);
    expect(descLeadingOf(expanded, 'compare_mobile')).toBe(29);
    expect(labelLayoutOf(expanded, 'compare_desktop')).toBe('row');
    expect(labelLayoutOf(expanded, 'compare_mobile')).toBe('column');
  });

  it('rings the phones in the foreground colour at 6 px and leaves the desktop panes unringed', () => {
    const expanded = expandFixture();
    const rings = ['ring_before', 'ring_after'].map((name) => layerOf(sectionOf(expanded, 'compare_mobile'), name));

    expect(rings.map((ring) => [ring?.width, ring?.height, ring?.options.position])).toEqual([
      [264, 558, '26:114'],
      [264, 558, '650:114'],
    ]);
    expect(rings[0]?.css).toContain('box-shadow: 0 0 0 6px $color.fg');
    expect(sectionOf(expanded, 'compare_mobile').layout.panes.map((pane: Bag) => pane.radius)).toEqual([24, 24]);
    expect(sectionOf(expanded, 'compare_desktop').inputs.map((input: Bag) => input.name)).not.toContain('ring_before');
  });

  it('expands to the pinned descriptor', () => {
    // The meta prose is the shell's pitch, not its descriptor: it grows with each mode the template gains.
    const { meta: _pitch, ...expanded } = expandFixture();
    const { meta: _pinnedPitch, ...pinned } = json(baselineFile);

    expect(expanded).toEqual(pinned);
  });
});

describe('evidence: the desktop and phone look, rendered', () => {
  beforeAll(() => fs.promises.mkdir(path.join(buildDir, 'raw'), { recursive: true }));

  afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

  it('renders the formula duration on the frame grid and passes quality control', async () => {
    const names = ['desktop-before', 'desktop-after', 'mobile-before', 'mobile-after'];
    const captures = Object.fromEntries(
      names.map((name) => [`raw/${name}.mp4`, path.join(buildDir, 'raw', `${name}.mp4`)])
    );

    await Promise.all(
      Object.entries(captures).map(([key, file]) => {
        const size = key.includes('mobile') ? '360x780' : '1024x768';
        const source = key.endsWith('before.mp4') ? 'testsrc2' : 'smptebars';
        const args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${source}=size=${size}:rate=30`, '-t', '8'];

        return execFileAsync('ffmpeg', [...args, '-pix_fmt', 'yuv420p', file]);
      })
    );

    const config = {
      buildDir,
      assetsDir: path.join(kit, 'library'),
      currentLocale: 'en',
      userVideoPaths: captures,
      qc: true,
    } as unknown as ProjectConfig;
    const captured: { qc?: QcReport; error?: Error } = {};
    const output = await compile(config, expandFixture() as unknown as TemplateDescriptor, {
      onQc: (report) => (captured.qc = report),
      onError: (error) => (captured.error = error),
    });

    expect(captured.error).toBeUndefined();
    expect(output).not.toBeNull();

    const probe = ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0'];
    const { stdout } = await execFileAsync('ffprobe', [...probe, output as string]);
    const duration = Number.parseFloat(stdout);
    const frames = frameCount(output as string);

    expect(duration).toBeCloseTo(21.12, 1);
    expect(Math.abs(frames - Math.round(duration * 30))).toBeLessThanOrEqual(1);
    expect(captured.qc?.findings.filter((finding) => finding.status === 'fail')).toEqual([]);
  }, 600_000);
});

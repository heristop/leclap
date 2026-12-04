import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { Filter } from '@/core/types';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import { comparisonRects, type Rect } from '@/core/layout/comparison-geometry';
import type { LayoutEnv } from '@/editor/presets/layout';
import { labelFilters, paneLabelGeometry } from '@/editor/presets/layout-labels';
import { comparisonGraph } from '@/editor/presets/layout-comparison';

function layout(overrides: Record<string, unknown> = {}, panes?: Record<string, unknown>[]): ComparisonLayout {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    duration: 2,
    panes: panes ?? [
      { source: 'a.webm', label: 'Avant', chip: 'v1.0' },
      { source: 'b.webm', label: 'Après', chip: 'v2.0' },
    ],
    ...overrides,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv & { font: (font: unknown) => string } {
  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration: 2,
    self: 'cmp',
    sections: [],
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    font: () => '/f/Ubuntu-Bold.ttf',
    ...overrides,
  };
}

const FRAME = { w: 1280, h: 720 };

function rectsOf(l: ComparisonLayout): [Rect, Rect] {
  return comparisonRects(l, FRAME, 'landscape');
}

function of(filters: Filter[], type: string): Filter[] {
  return filters.filter((f) => f.type === type);
}

function values(filter: Filter): Record<string, unknown> {
  return (filter.values ?? {}) as Record<string, unknown>;
}

describe('labelFilters on a wipe', () => {
  const wiped = () => layout({ reveal: 'wipe' });
  const rects = (l: ComparisonLayout) => rectsOf(l);

  it("the after pill sits at the pane's right edge", () => {
    const l = wiped();
    const [, R] = rects(l);
    const { width } = paneLabelGeometry(l, FRAME, 'Après');
    const boxes = of(labelFilters(l, rects(l), env()), 'drawbox').map(values);

    expect(Number(boxes[1].x)).toBe(R.x + R.w - width);
    expect(Number(boxes[1].w)).toBe(width);
  });

  it('its chip ends before the pill', () => {
    const l = wiped();
    const filters = labelFilters(l, rects(l), env());
    const pill = Number(of(filters, 'drawbox').map(values)[1].x);
    const chip = of(filters, 'drawtext')
      .map(values)
      .find((v) => v.textExpr === 'v2.0');

    expect(Number(chip?.x)).toBeLessThan(pill);
  });

  it('the before label is unchanged', () => {
    const l = wiped();
    const side = layout({ reveal: 'side-by-side' });
    const pair = rects(l);
    const first = (ls: ComparisonLayout) =>
      labelFilters(ls, pair, env()).filter(
        (f) => JSON.stringify(f).includes('f96f99') || /Avant|v1\.0/.test(JSON.stringify(f))
      );

    expect(first(l)).toEqual(first(side));
  });

  it('a chip with no pill keeps the margin from the pane edge', () => {
    const l = layout({ reveal: 'wipe' }, [
      { source: 'a.webm', label: 'Avant' },
      { source: 'b.webm', chip: 'v2.0' },
    ]);
    const [, R] = rects(l);
    const { margin, size } = paneLabelGeometry(l, FRAME);
    const chip = of(labelFilters(l, rects(l), env()), 'drawtext')
      .map(values)
      .find((v) => v.textExpr === 'v2.0');
    const right = Number(chip?.x) + Math.round(4 * size.chip * 0.62);

    expect(right).toBeLessThanOrEqual(R.x + R.w - margin);
    expect(right).toBeGreaterThan(R.x + R.w - margin - 2);
  });
});

describe('labelFilters', () => {
  it('draws no pill at labelHeight 0 (drawbox reads h=0 as the whole frame), and keeps the copy', () => {
    const l = layout({ geometry: { labelHeight: 0 } });
    const filters = labelFilters(l, rectsOf(l), env());

    expect(of(filters, 'drawbox')).toEqual([]);
    expect(of(filters, 'drawtext').length).toBeGreaterThan(0);
  });

  it('draws a pill and a centred label above each pane', () => {
    const l = layout();
    const filters = labelFilters(l, rectsOf(l), env());
    const boxes = of(filters, 'drawbox').map(values);

    // pane y 152 - 16 - 36 = 100; pane x 32 and 32 + 592 + 32 = 656
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toMatchObject({ x: '32', y: '100', w: '96', h: '36', color: '0xf96f99', t: 'fill' });
    expect(boxes[1]).toMatchObject({ x: '656', y: '100', w: '96', h: '36', color: '0x9298fb', t: 'fill' });

    const labels = of(filters, 'drawtext').map(values);
    const first = labels.find((v) => v.textExpr === 'Avant');

    expect(first?.x).toBe("'32+(96-text_w)/2'");
    expect(first?.fontsize).toBe(20);
    expect(first?.fontfile).toBe('/f/Ubuntu-Bold.ttf');
  });

  it('draws the chip on the pill baseline, 16 px to its right', () => {
    const l = layout({ labels: { chipSize: 16 } });
    const texts = of(labelFilters(l, rectsOf(l), env()), 'drawtext').map(values);
    const label = texts.find((v) => v.textExpr === 'Avant');
    const chip = texts.find((v) => v.textExpr === 'v1.0');

    expect(chip?.x).toBe('144');
    expect(chip?.fontsize).toBe(16);
    expect(chip?.y).toBe(label?.y);
  });

  it('uses the pane accent and the label colours', () => {
    const l = layout({ labels: { color: '#101010', chipColor: '#eeeeee' } }, [
      { source: 'a.webm', label: 'Avant', chip: 'x', accent: '#112233' },
      { source: 'b.webm' },
    ]);
    const filters = labelFilters(l, rectsOf(l), env());

    expect(values(of(filters, 'drawbox')[0]).color).toBe('0x112233');
    expect(values(of(filters, 'drawtext')[0]).fontcolor).toBe('0x101010');
    expect(values(of(filters, 'drawtext')[1]).fontcolor).toBe('0xeeeeee');
  });

  it('draws nothing for a pane without label or chip', () => {
    const l = layout({}, [{ source: 'a.webm', label: 'Avant' }, { source: 'b.webm' }]);
    const filters = labelFilters(l, rectsOf(l), env());

    expect(of(filters, 'drawbox')).toHaveLength(1);
    expect(of(filters, 'drawtext')).toHaveLength(1);
    expect(labelFilters(layout({}, [{ source: 'a.webm' }, { source: 'b.webm' }]), rectsOf(l), env())).toEqual([]);
  });

  it('puts a chip with no label at the pane edge, with no pill', () => {
    const l = layout({}, [{ source: 'a.webm', chip: 'v1' }, { source: 'b.webm' }]);
    const filters = labelFilters(l, rectsOf(l), env());

    expect(of(filters, 'drawbox')).toEqual([]);
    expect(values(of(filters, 'drawtext')[0]).x).toBe('32');
  });

  it('uses the font the env resolves', () => {
    const asked: unknown[] = [];
    const l = layout({ labels: { font: 'bebas' } });

    labelFilters(l, rectsOf(l), {
      ...env(),
      font: (font) => {
        asked.push(font);

        return '/f/Ubuntu-Bold.ttf';
      },
    });

    expect(asked.every((font) => font === 'bebas')).toBe(true);
    expect(asked.length).toBeGreaterThan(0);
  });

  it('honours geometry.labelHeight and scales with the frame', () => {
    const l = layout({ geometry: { labelHeight: 48 } });
    const box = values(of(labelFilters(l, rectsOf(l), env()), 'drawbox')[0]);

    expect(box).toMatchObject({ y: '88', h: '48' });

    const big = { w: 2560, h: 1440 };
    const rects = comparisonRects(l, big, 'landscape');
    const bigBox = values(of(labelFilters(l, rects, env({ width: big.w, height: big.h })), 'drawbox')[0]);

    expect(bigBox).toMatchObject({ w: '192', h: '96', y: '176' });
  });

  it('widens the pill for a long label', () => {
    const l = layout({}, [{ source: 'a.webm', label: 'A much longer caption' }, { source: 'b.webm' }]);
    const box = values(of(labelFilters(l, rectsOf(l), env()), 'drawbox')[0]);

    expect(Number(box.w)).toBeGreaterThan(96);
  });

  it('draws nothing and warns when drawtext or drawbox is absent', () => {
    const warn: string[] = [];
    const l = layout();
    const filters = labelFilters(l, rectsOf(l), env({ missing: new Set(['drawtext']), warn: (m) => warn.push(m) }));

    expect(filters).toEqual([]);
    expect(warn[0]).toContain('[comparison_labels_unavailable]');
  });
});

describe('comparisonGraph labels', () => {
  it('appends the labels to the last overlay chain', () => {
    const l = layout();
    const chains = comparisonGraph(
      l,
      env({
        sizes: [
          { w: 640, h: 480 },
          { w: 640, h: 480 },
        ],
      })
    );
    const last = chains.at(-1);
    const types = last?.filters.map((f) => f.type) ?? [];

    expect(types[0]).toBe('overlay');
    expect(types).toContain('drawbox');
    expect(types).toContain('drawtext');
    expect(chains.slice(0, -1).flatMap((c) => c.filters.map((f) => f.type))).not.toContain('drawtext');
  });
});

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FONT = resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../../leclap-creative-kit/src/library/fonts/Rubik.ttf'
);

function hasDrawtext(): boolean {
  const probe = spawnSync(ffmpeg, ['-hide_banner', '-filters'], { encoding: 'utf8' });

  return probe.status === 0 && probe.stdout.includes(' drawtext ');
}

// The chain as FFmpeg reads it: option values joined the way the formatter does (textExpr emitted as text='…').
function serialise(filter: Filter): string {
  const parts = Object.entries(values(filter)).map(([key, value]) =>
    key === 'textExpr' ? `text='${String(value)}'` : `${key}=${String(value)}`
  );

  return `${filter.type}=${parts.join(':')}`;
}

describe.skipIf(!hasDrawtext())('labels, real render', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cmp-labels-'));

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const hostile = String.raw`APRÈS : 100% 'ok' {{x}} \ %{pts} [a];b,c=d`;

  function draw(chain: string, out: string): Buffer {
    execFileSync(
      ffmpeg,
      ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x202020:s=1280x720', '-frames:v', '1', '-vf', chain, out],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );

    return readFileSync(out);
  }

  it('draws hostile copy literally and keeps one filter per draw', () => {
    const l = layout({}, [{ source: 'a.webm', label: hostile }, { source: 'b.webm' }]);
    const filters = labelFilters(l, rectsOf(l), { ...env(), font: () => FONT });
    const text = of(filters, 'drawtext')[0];

    expect(values(text).expansion).toBe('none');

    const chain = filters.map(serialise).join(',');

    // Every filter in the serialised chain is one of ours: the copy added no separator of its own.
    expect(chain.split(/,(?=drawbox=|drawtext=)/)).toHaveLength(filters.length);

    // Reference: the same text read from a file, which FFmpeg never parses as a filter option.
    const file = join(dir, 'label.txt');
    writeFileSync(file, hostile.replace(/'/g, '’'));
    const reference = filters.map((f) =>
      f === text ? serialise(f).replace(/text='.*'$/s, `textfile=${file}`) : serialise(f)
    );
    const drawn = draw(chain, join(dir, 'drawn.png'));
    const expected = draw(reference.join(','), join(dir, 'expected.png'));
    const blank = draw('null', join(dir, 'blank.png'));

    expect(drawn.equals(blank)).toBe(false);
    expect(drawn.equals(expected)).toBe(true);
  });
});

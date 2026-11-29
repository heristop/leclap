import 'reflect-metadata';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { labelFit, labelFitErrors } from '@/services/geometry/label-fit';
import { nodeLabelFit } from '@/services/geometry/node-geometry';
import { paneLabelGeometry } from '@/editor/presets/layout-labels';
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';

const here = path.dirname(fileURLToPath(import.meta.url));
const kitFonts = path.resolve(here, '../../leclap-creative-kit/src/library/fonts');

async function loadFont(file: string): Promise<Uint8Array | null> {
  return fs.promises.readFile(path.join(kitFonts, file)).catch(() => null);
}

const opts = { loadFont };

function pane(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { source: 'a.webm', ...extra };
}

function section(panes: Record<string, unknown>[], labels?: Record<string, unknown>): Record<string, unknown> {
  return {
    type: 'color_background',
    name: 'cmp',
    options: { duration: 2 },
    layout: { type: 'comparison', duration: 2, panes, ...(labels && { labels }) },
  };
}

function tpl(extra: Record<string, unknown>, labels?: Record<string, unknown>, global: Record<string, unknown> = {}) {
  return {
    global: { orientation: 'landscape', musicEnabled: false, ...global },
    sections: [section([pane(extra), pane()], labels)],
  };
}

describe('labelFitErrors', () => {
  it('accepts BEFORE in the default pill', async () => {
    expect(await labelFitErrors(tpl({ label: 'BEFORE' }), opts)).toEqual([]);
  });

  it('reports a label wider than its pane with both widths', async () => {
    const found = await labelFitErrors(tpl({ label: 'AVANT LA MODIFICATION '.repeat(4).trim() }), opts);

    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      code: 'label_overflow',
      path: 'sections[0].layout.panes[0].label',
      kind: 'judgement',
    });
    expect(found[0].message).toMatch(
      /^the label is \d+px wide, \d+px available at size 20: shorten it or lower labels\.size$/
    );
  });

  it('measures in the format the render selects (--format), not the base orientation', async () => {
    const label = 'AVANT LA MODIF AVANT LA MODIF';

    expect(await labelFitErrors(tpl({ label }), opts)).toEqual([]);
    expect((await nodeLabelFit(tpl({ label }), { ...opts, format: 'portrait' })).errors.map((e) => e.code)).toEqual([
      'label_overflow',
    ]);
  });

  it('applies a format patch to a section a partial makes, as the build does (format after expansion)', async () => {
    const label = 'AVANT LA MODIF AVANT LA MODIF';
    const made = tpl({ label });
    const template = {
      global: made.global,
      partials: [{ id: 'cmp-partial', sections: made.sections }],
      sections: [{ type: 'partial', ref: 'cmp-partial' }],
      formats: { portrait: { sections: { cmp: { layout: { labels: { size: 8 } } } } } },
    };

    expect((await nodeLabelFit(template, { ...opts, format: 'portrait' })).errors).toEqual([]);
    expect((await nodeLabelFit({ ...template, formats: {} }, { ...opts, format: 'portrait' })).errors).toHaveLength(1);
  });

  it('reports a label wider than the pill the renderer draws for it', async () => {
    // The pill is sized from an average glyph width; a run of wide capitals spills out of it.
    const found = await labelFitErrors(tpl({ label: 'WWWWWWWWWW' }), opts);

    expect(found.map((e) => e.code)).toEqual(['label_overflow']);
  });

  it('measures against the geometry the renderer draws with', async () => {
    const layout = ComparisonLayoutSchema.parse({ type: 'comparison', duration: 2, panes: [pane(), pane()] });
    const geometry = paneLabelGeometry(layout, { w: 1280, h: 720 }, 'WWWWWWWWWW');
    const found = await labelFitErrors(tpl({ label: 'WWWWWWWWWW' }), opts);
    const inner = geometry.width - 2 * geometry.padding;

    expect(found[0].message).toContain(`${inner}px available`);
  });

  it('reports a chip wider than the room beside the pill', async () => {
    const found = await labelFitErrors(
      tpl({ label: 'BEFORE', chip: 'a chip far too long for the room it has '.repeat(2) }),
      opts
    );

    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: 'label_overflow', path: 'sections[0].layout.panes[0].chip' });
    expect(found[0].message).toMatch(/^the chip is \d+px wide, \d+px available at size 20/);
  });

  it('reports a pill the estimate grows past the pane even when the text would fit', async () => {
    const label = 'Checkout flow after the redesign of the cart page ok';
    const found = await labelFitErrors(tpl({ label }), opts);

    expect(label).toHaveLength(52);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: 'label_overflow', path: 'sections[0].layout.panes[0].label' });
    expect(found[0].message).toMatch(/pill is \d+px wide, \d+px available \(the pane\)/);
  });

  it('measures the text the renderer draws: typographic quotes, trimmed', async () => {
    const plain = await labelFit(tpl({ label: 'BEFORE' }), opts);
    const padded = await labelFit(tpl({ label: '  BEFORE  ' }), opts);

    expect(plain.errors).toEqual([]);
    expect(padded.errors).toEqual([]);

    const quoted = await labelFitErrors(tpl({ label: "WWWWWWW'" }), opts);
    const typographic = await labelFitErrors(tpl({ label: 'WWWWWWW’' }), opts);

    expect(quoted.map((e) => e.message)).toEqual(typographic.map((e) => e.message));
  });

  it('tolerates a couple of px over the inner width but not a few more', async () => {
    const layout = ComparisonLayoutSchema.parse({ type: 'comparison', duration: 2, panes: [pane(), pane()] });
    const inner = (label: string) => {
      const g = paneLabelGeometry(layout, { w: 1280, h: 720 }, label);

      return g.width - 2 * g.padding;
    };
    const widths = async (label: string) => {
      const found = await labelFitErrors(tpl({ label }), opts);

      return found.length === 0 ? null : Number(/is (\d+)px wide/.exec(found[0].message)?.[1]);
    };

    expect(await widths('BEFORE')).toBeNull();
    // 'WWWWWWW' overflows its pill by far more than the tolerance; the reported excess is real.
    const over = await widths('WWWWWWW');

    expect(over).not.toBeNull();
    expect((over as number) - inner('WWWWWWW')).toBeGreaterThan(2);
  });

  it('accepts a short chip', async () => {
    expect(await labelFitErrors(tpl({ label: 'BEFORE', chip: 'v1.0' }), opts)).toEqual([]);
  });

  it('lowering labels.size makes the copy fit', async () => {
    const copy = { label: 'AVANT LA MODIFICATION '.repeat(3).trim() };

    expect(await labelFitErrors(tpl(copy), opts)).not.toEqual([]);
    expect(await labelFitErrors(tpl(copy, { size: 8 }), opts)).toEqual([]);
  });

  describe('template fonts', () => {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-label-fit-'));

    fs.copyFileSync(path.join(kitFonts, 'BebasNeue.ttf'), path.join(scratch, 'Condensed.ttf'));
    fs.copyFileSync(path.join(kitFonts, 'Rubik.ttf'), path.join(scratch, 'Wide.ttf'));
    afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

    function branded(src: string) {
      return tpl({ label: 'WWWWWWWWWW' }, { font: 'Brand' }, { fonts: [{ family: 'Brand', src }] });
    }

    it('measures with the template face, not the default', async () => {
      const options = { ...opts, assetsDir: scratch };
      const condensed = await labelFit(branded('Condensed.ttf'), options);
      const wide = await labelFit(branded('Wide.ttf'), options);

      expect(condensed.errors).toEqual([]);
      expect(wide.errors.map((e) => e.code)).toEqual(['label_overflow']);
    });

    it('measures with a face the project declares through a merged scope', async () => {
      const scoped = tpl(
        { label: 'WWWWWWWWWW' },
        { font: 'Brand' },
        { scopes: { house: { project: 'house', defaults: { fonts: [] } } }, fonts: '{{ house.fonts }}' }
      );
      const project = (src: string) => ({ house: { fonts: [{ family: 'Brand', src }] } });
      const condensed = await labelFit(scoped, { ...opts, assetsDir: scratch, project: project('Condensed.ttf') });
      const wide = await labelFit(scoped, { ...opts, assetsDir: scratch, project: project('Wide.ttf') });

      expect(condensed).toEqual({ errors: [], warnings: [] });
      expect(wide.errors.map((e) => e.code)).toEqual(['label_overflow']);
    });

    it('reports label_unmeasured, as a warning, when the face cannot be loaded', async () => {
      const found = await labelFit(branded('Missing.ttf'), { ...opts, assetsDir: scratch });

      expect(found.errors).toEqual([]);
      expect(found.warnings).toMatchObject([
        { code: 'label_unmeasured', severity: 'warn', path: 'sections[0].layout.panes[0].label' },
      ]);
    });
  });

  it('reports label_unmeasured when the registry font cannot be loaded', async () => {
    const found = await labelFit(tpl({ label: 'BEFORE' }), { loadFont: async () => null });

    expect(found.errors).toEqual([]);
    expect(found.warnings.map((w) => w.code)).toEqual(['label_unmeasured']);
  });

  it('measures the resolved copy of a repeated section and reports the authored path', async () => {
    const template = {
      global: {
        orientation: 'landscape',
        musicEnabled: false,
        fields: {
          views: {
            type: 'list',
            items: { type: 'object', properties: { name: { type: 'text' } } },
            default: [{ name: 'BEFORE' }, { name: 'AVANT LA MODIFICATION '.repeat(4).trim() }],
          },
        },
      },
      sections: [{ ...section([pane({ label: '{{ item.name }}' }), pane()]), repeat: { over: 'views' } }],
    };
    const found = await labelFitErrors(template, opts);

    expect(found).toHaveLength(1);
    expect(found[0].path).toBe('sections[0].layout.panes[0].label');
  });

  it('is silent for a template without a comparison', async () => {
    const plain = { global: {}, sections: [{ type: 'color_background', name: 'a', options: { duration: 1 } }] };

    expect(await labelFit(plain, opts)).toEqual({ errors: [], warnings: [] });
  });
});

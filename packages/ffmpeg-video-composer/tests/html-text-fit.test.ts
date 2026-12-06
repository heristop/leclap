import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { fillHtmlPlaceholders, HTML_LAYER_DENSITY, prepareHtmlLayer } from '@/core/html/html-layer';
import { nodeLabelFit } from '@/services/geometry/node-geometry';
import { createNodeHtmlRasteriser } from '@/services/html-node/html-rasteriser-node';
import { nodeTextFitErrors } from '@/services/html-node/html-text-fit-node';
import { resolveThemeDescriptor } from '@/core/theme/resolve';
import { APP_PARTIALS } from '../../leclap-creative-kit/src/partials.generated';

// html_text_overflow: copy an HTML layer would cut at a box edge is refused before a render, measured by laying the
// layer out with the fonts the render draws it with. The case it was built for: the evidence-house intro gave the
// summary a 40 px box holding one line, and a summary that wraps onto two was cut at its top and its bottom.

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');
const kitFonts = path.join(kit, 'library/fonts');
const loadFont = (file: string): Promise<Uint8Array | null> =>
  fs.promises.readFile(path.join(kitFonts, file)).catch(() => null);

const SUMMARY = 'Viewport cursor switches both ways, the I-beam over page text, your own cursor image';
const HEADLINE = 'YOUR CURSOR, YOUR RULES';
const LINE_CSS = (height: number) =>
  `.line { display: flex; align-items: center; width: 864px; height: ${height}px } ` +
  '.summary { margin: 0; font: 400 24px Rubik; line-height: 32px; color: #ffffff }';

// One HTML layer holding the summary field, in a box of the given height.
function summaryCard(height: number) {
  return {
    global: { orientation: 'landscape', musicEnabled: false, fields: { summary: { type: 'text' } } },
    sections: [
      {
        type: 'color_background',
        name: 'evidence_intro',
        options: { duration: 2, backgroundColor: '#141416' },
        inputs: [
          {
            type: 'html',
            name: 'summary',
            width: 864,
            height,
            html: '<div class="line"><p class="summary">{{ summary }}</p></div>',
            css: LINE_CSS(height),
          },
        ],
      },
    ],
  };
}

describe('html_text_overflow', () => {
  it('refuses a summary that wraps onto two lines in a one-line box, naming the field and both counts', async () => {
    const errors = await nodeTextFitErrors(summaryCard(40), { fields: { summary: SUMMARY }, loadFont });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: 'html_text_overflow', path: 'summary', kind: 'judgement' });
    expect(errors[0].message).toBe(
      'the copy wraps onto 2 lines in the summary layer of evidence_intro, its 864×40 px box holds 1: it is cut at the box edge'
    );
    expect(errors[0].hint).toBe('Shorten the copy to 1 line, or give the layer room for 2 lines.');
  });

  it('accepts the same summary in a box that holds two lines, and a short one in one line', async () => {
    await expect(nodeTextFitErrors(summaryCard(64), { fields: { summary: SUMMARY }, loadFont })).resolves.toEqual([]);
    await expect(
      nodeTextFitErrors(summaryCard(40), { fields: { summary: 'One button that confirms' }, loadFont })
    ).resolves.toEqual([]);
  });

  it('lets a line box pass its room by its half leading: no glyph is cut there', async () => {
    const card = summaryCard(40);
    const kind = {
      ...card.sections[0].inputs[0],
      css: '.line { display: flex; align-items: center; width: 864px; height: 40px } .summary { margin: 0; font: 400 14px Rubik; line-height: 42px }',
    };

    await expect(
      nodeTextFitErrors(
        { ...card, sections: [{ ...card.sections[0], inputs: [kind] }] },
        {
          fields: { summary: 'EVIDENCE' },
          loadFont,
        }
      )
    ).resolves.toEqual([]);
  });

  it('refuses copy a fixed-height column squeezes, and names copy no field holds by its text', async () => {
    const column = {
      type: 'html',
      name: 'card',
      width: 400,
      height: 90,
      html: '<div class="c"><p class="h">REVIEW EVERY SINGLE CHANGE OF THIS BRANCH</p><p class="s">Static copy</p></div>',
      css: '.c { display: flex; flex-direction: column; width: 400px; height: 90px } .h { margin: 0; font: 500 40px Oswald; line-height: 48px } .s { margin: 0; font: 400 20px Rubik; line-height: 24px }',
    };
    const template = { ...summaryCard(40), sections: [{ ...summaryCard(40).sections[0], inputs: [column] }] };
    const errors = await nodeTextFitErrors(template, { loadFont });

    expect(errors.map((error) => error.path)).toContain('sections[0].inputs[0].html');
    expect(errors.find((error) => error.message.includes('"REVIEW'))?.message).toMatch(/wraps onto \d lines/);
  });

  it('does not judge a layer whose face cannot be loaded', async () => {
    const errors = await nodeTextFitErrors(summaryCard(40), {
      fields: { summary: SUMMARY },
      loadFont: async () => null,
    });

    expect(errors).toEqual([]);
  });

  it('is part of the copy fit validate, render and the MCP tools run', async () => {
    const fit = await nodeLabelFit(summaryCard(40), { fields: { summary: SUMMARY }, loadFont });

    expect(fit.errors.map((error) => `${error.code} ${error.path}`)).toEqual(['html_text_overflow summary']);
  });
});

// The layer as the render draws it: the PNG of the evidence-house summary, laid over the intro card. Nothing may touch
// the top or the bottom row of the layer, where the frame cuts it.

function paeth(left: number, up: number, upLeft: number): number {
  const p = left + up - upLeft;
  const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - upLeft)];

  if (pa <= pb && pa <= pc) return left;

  return pb <= pc ? up : upLeft;
}

// The alpha of every pixel of a resvg PNG (8-bit RGBA, non-interlaced), row by row.
function alphaRows(png: Uint8Array): number[][] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const [width, height] = [view.getUint32(16), view.getUint32(20)];
  const chunks: Uint8Array[] = [];

  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at);

    if (String.fromCodePoint(...png.subarray(at + 4, at + 8)) === 'IDAT') {
      chunks.push(png.subarray(at + 8, at + 8 + length));
    }

    at += 12 + length;
  }

  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  const rgba = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];

    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? rgba[y * stride + x - 4] : 0;
      const up = y > 0 ? rgba[(y - 1) * stride + x] : 0;
      const upLeft = x >= 4 && y > 0 ? rgba[(y - 1) * stride + x - 4] : 0;
      const predictors = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)];

      rgba[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + predictors[filter]) & 0xff;
    }
  }

  return Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => rgba[(y * width + x) * 4 + 3])
  );
}

type Bag = Record<string, any>;

const shell = (id: string): Bag =>
  JSON.parse(fs.readFileSync(path.join(kit, 'templates/evidence', `${id}.json`), 'utf8')) as Bag;

describe('the evidence-house summary, drawn', () => {
  it('draws a two-line summary inside its layer, clear of the top and the bottom edge', async () => {
    const content = {
      ticket: 'SHOP-482',
      summary: SUMMARY,
      intro: { headline: HEADLINE },
      viewports: [
        {
          name: 'desktop',
          sides: [
            { capture: 'raw/before.webm', pane: { title: 'Before' } },
            { capture: 'raw/after.webm', pane: { title: 'After' } },
          ],
        },
      ],
    };
    const expansion = expandSectionsSafe({ ...shell('evidence-house'), partials: APP_PARTIALS }, content, {
      project: { name: 'LeClap' },
    });

    if (!expansion.ok) throw new Error(expansion.error.message);

    const themed = resolveThemeDescriptor(expansion.data as never) as Bag;
    const intro = themed.sections.find((section: Bag) => section.name === 'evidence_intro');
    const layer = intro.inputs.find((input: Bag) => input.name === 'summary');
    const html = fillHtmlPlaceholders(layer.html, () => undefined).html;
    const prepared = prepareHtmlLayer({ html, css: layer.css, width: layer.width, height: layer.height }, 'Rubik');
    const fonts = await Promise.all(
      prepared.faces.map(async (face) => ({ ...face, data: (await loadFont(face.file)) as Uint8Array }))
    );
    const { png } = await createNodeHtmlRasteriser().render({
      element: prepared.element,
      width: layer.width,
      height: layer.height,
      density: HTML_LAYER_DENSITY,
      fonts,
    });
    const rows = alphaRows(png);
    const inked = (row: number[]) => row.some((alpha) => alpha > 0);

    expect(layer.height).toBeGreaterThanOrEqual(64);
    expect(rows.filter(inked).length).toBeGreaterThan(0);
    expect(inked(rows[0])).toBe(false);
    expect(inked(rows.at(-1) as number[])).toBe(false);
  });
});

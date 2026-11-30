import 'reflect-metadata';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { labelFit } from '@/services/geometry/label-fit';
import { nodeGlyphWarnings } from '@/services/html-node/html-glyphs-node';

// A character the chosen font has no glyph for draws as a box, and FFmpeg and Satori both exit 0: validate and
// render say so (glyph_missing, advisory), naming the character and the font. Righteous and Rubik have no '→'.

const here = path.dirname(fileURLToPath(import.meta.url));
const kitFonts = path.resolve(here, '../../leclap-creative-kit/src/library/fonts');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-glyphs-'));

fs.copyFileSync(path.join(here, 'fixtures/fonts/Righteous.ttf'), path.join(scratch, 'Brand.ttf'));
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

const loadFont = (file: string): Promise<Uint8Array | null> =>
  fs.promises.readFile(path.join(kitFonts, file)).catch(() => null);
const options = { loadFont, assetsDir: scratch };
const GLOBAL = { orientation: 'landscape', musicEnabled: false, fonts: [{ family: 'Brand', src: 'Brand.ttf' }] };

function htmlCard(text: string, stack = 'Brand') {
  return {
    global: GLOBAL,
    sections: [
      {
        type: 'color_background',
        name: 'card',
        options: { duration: 2, backgroundColor: '#000000' },
        inputs: [
          {
            type: 'html',
            name: 'card',
            width: 600,
            height: 100,
            html: `<p class="t">${text}</p>`,
            css: `.t { margin: 0; font: 400 24px ${stack} }`,
          },
        ],
      },
    ],
  };
}

function comparison(label: string) {
  return {
    global: GLOBAL,
    sections: [
      {
        type: 'color_background',
        name: 'cmp',
        options: { duration: 2 },
        layout: {
          type: 'comparison',
          duration: 2,
          panes: [{ source: 'a.webm', label }, { source: 'b.webm' }],
          labels: { font: 'Brand' },
        },
      },
    ],
  };
}

describe('glyph_missing', () => {
  it('names the character and the font of an html layer that would draw a box', async () => {
    const warnings = await nodeGlyphWarnings(htmlCard('SHOP → 482'), options);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ code: 'glyph_missing', severity: 'warn', path: 'sections[0].inputs[0].html' });
    expect(warnings[0].message).toContain('"→"');
    expect(warnings[0].message).toContain('Brand');
  });

  it('draws a glyph the primary lacks from the next family of the stack, and says nothing', async () => {
    const warnings = await nodeGlyphWarnings(htmlCard('SHOP → 482', 'Brand, Playfair Display'), options);

    expect(warnings).toEqual([]);
  });

  it('still reports a glyph no family of the stack has', async () => {
    const warnings = await nodeGlyphWarnings(htmlCard('SHOP ☂ 482', 'Brand, Playfair Display'), options);

    expect(warnings.map((w) => w.code)).toEqual(['glyph_missing']);
  });

  it('is silent when every character has a glyph', async () => {
    expect(await nodeGlyphWarnings(htmlCard('SHOP 482 &amp; more'), options)).toEqual([]);
  });

  it('reads the faces a merged scope declares, with the project values', async () => {
    const scoped = {
      ...htmlCard('SHOP → 482'),
      global: {
        orientation: 'landscape',
        musicEnabled: false,
        scopes: { house: { project: 'house', defaults: { fonts: [] } } },
        fonts: '{{ house.fonts }}',
      },
    };
    const project = { house: { fonts: [{ family: 'Brand', src: 'Brand.ttf' }] } };

    expect((await nodeGlyphWarnings(scoped, { ...options, project })).map((w) => w.code)).toEqual(['glyph_missing']);
  });

  it('warns on a comparison label its font cannot draw, and still measures it', async () => {
    const found = await labelFit(comparison('→ AFTER'), options);

    expect(found.errors).toEqual([]);
    expect(found.warnings).toMatchObject([
      { code: 'glyph_missing', severity: 'warn', path: 'sections[0].layout.panes[0].label' },
    ]);
    expect(found.warnings[0].message).toContain('"→"');
    // The font the author named, not the stand-in slot the engine stages it under.
    expect(found.warnings[0].message).toContain('the font Brand has no');
    expect(found.warnings[0].message).not.toContain('global.fonts');
  });
});

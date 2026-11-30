import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { previewHtmlLayer } from '@/services/html-raster/html-layer-preview';
import { createNodeHtmlRasteriser } from '@/services/html-node/html-rasteriser-node';

// A glyph the first family of a stack lacks is drawn from the next family: Righteous has no '→', Playfair Display has.
const here = path.dirname(fileURLToPath(import.meta.url));
const kitFonts = path.resolve(here, '../../leclap-creative-kit/src/library/fonts');
const brand = new Uint8Array(fs.readFileSync(path.join(here, 'fixtures/fonts/Righteous.ttf')));
const templateFonts = [{ family: 'Brand', file: 'Brand.ttf', data: brand }];
const loadFont = async (file: string) => new Uint8Array(await fs.promises.readFile(path.join(kitFonts, file)));

async function png(stack: string): Promise<Buffer> {
  const preview = await previewHtmlLayer(
    {
      html: '<p class="t">→</p>',
      css: `.t { margin: 0; font: 400 40px ${stack}; color: #000000 }`,
      width: 80,
      height: 60,
      loadFont,
      templateFonts,
    },
    createNodeHtmlRasteriser()
  );

  return Buffer.from(preview.png);
}

describe('a font stack with a fallback family', () => {
  it('draws the glyph from the fallback instead of a box', async () => {
    const [boxed, fallback, alone] = await Promise.all([
      png('Brand'),
      png('Brand, "Playfair Display"'),
      png('"Playfair Display"'),
    ]);

    expect(fallback.equals(boxed)).toBe(false);
    expect(fallback.equals(alone)).toBe(true);
  });
});

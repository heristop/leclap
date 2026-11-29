import { describe, expect, it } from 'vitest';
import { kineticFontFile } from '@/core/kinetic/resolve';
import { subtitleFontFile } from '@/core/captions/style';
import { resolveFontFile } from '@/editor/presets/text';
import { graphicToFilters } from '@/editor/presets/graphics';
import { GraphicSchema } from '@/schemas/graphics.schemas';
import { pickTemplateFont, type StagedFace } from '@/core/template-font-pick';

function face(family: string, weight: number, style: 'normal' | 'italic' = 'normal'): StagedFace {
  return { family, weight, style, file: `/b/${family}-${weight}${style === 'italic' ? 'i' : ''}.ttf` };
}

const faces = [face('Ubuntu', 400), face('Ubuntu', 500), face('Ubuntu', 700), face('Ubuntu', 400, 'italic')];

describe('pickTemplateFont', () => {
  it('picks the exact weight', () => {
    expect(pickTemplateFont({ family: 'Ubuntu', weight: 700 }, faces)).toBe('/b/Ubuntu-700.ttf');
  });

  it('picks the nearest weight, lighter first on a tie', () => {
    expect(pickTemplateFont({ family: 'Ubuntu', weight: 600 }, faces)).toBe('/b/Ubuntu-500.ttf');
    expect(pickTemplateFont({ family: 'Ubuntu', weight: 900 }, faces)).toBe('/b/Ubuntu-700.ttf');
  });

  it('defaults a family name to weight 400 upright', () => {
    expect(pickTemplateFont('Ubuntu', faces)).toBe('/b/Ubuntu-400.ttf');
  });

  it('honours the requested style', () => {
    expect(pickTemplateFont({ family: 'Ubuntu', style: 'italic' }, faces)).toBe('/b/Ubuntu-400i.ttf');
  });

  it('matches the family case-insensitively', () => {
    expect(pickTemplateFont('ubuntu', faces)).toBe('/b/Ubuntu-400.ttf');
    expect(pickTemplateFont({ family: ' UBUNTU ', weight: 700 }, faces)).toBe('/b/Ubuntu-700.ttf');
  });

  it('returns null for a registry font, a file name or nothing', () => {
    expect(pickTemplateFont('rubik', faces)).toBeNull();
    expect(pickTemplateFont('Rubik.ttf', faces)).toBeNull();
    expect(pickTemplateFont(undefined, faces)).toBeNull();
    expect(pickTemplateFont('Ubuntu', [])).toBeNull();
  });

  it('lets a declared family win over a registry id of the same name', () => {
    expect(pickTemplateFont('Rubik', [face('Rubik', 400)])).toBe('/b/Rubik-400.ttf');
  });
});

describe('drawn text resolvers consult the template faces first', () => {
  const brand = [face('Brand', 400), face('Brand', 700)];

  it('kinetic text', () => {
    expect(kineticFontFile('Brand', brand)).toBe('/b/Brand-400.ttf');
    expect(kineticFontFile('Brand')).toBe('Brand');
    expect(kineticFontFile('rubik', brand)).toBe('Rubik.ttf');
  });

  it('subtitle tracks', () => {
    expect(subtitleFontFile('brand', brand)).toBe('/b/Brand-400.ttf');
    expect(subtitleFontFile('rubik', brand)).toBe('Rubik.ttf');
  });

  it('caption, title card and overlay fonts, objects included', () => {
    expect(resolveFontFile({ family: 'Brand', weight: 700 }, 'Oswald.ttf', brand)).toBe('/b/Brand-700.ttf');
    expect(resolveFontFile('pacifico', 'Oswald.ttf', brand)).toBe('Pacifico.ttf');
    expect(resolveFontFile({ family: 'Inter' }, 'Oswald.ttf', brand)).toEqual({ family: 'Inter' });
  });
});

describe('chart and ticker graphics consult the template faces', () => {
  const frame = { width: 1280, height: 720, fps: 30, fonts: [face('Brand', 400)] };
  const fonts = (spec: unknown, withFaces = true): unknown[] =>
    graphicToFilters(GraphicSchema.parse(spec), withFaces ? frame : { ...frame, fonts: undefined })
      .filter((filter) => filter.type === 'drawtext')
      .map((filter) => (filter.values as Record<string, unknown>).fontfile);

  it('draws chart values, chart labels and the ticker in the declared face', () => {
    const chart = { type: 'bars-chart', values: [1, 2], labels: ['A', 'B'], font: 'Brand' };

    expect(new Set(fonts(chart))).toEqual(new Set(['/b/Brand-400.ttf']));
    expect(fonts({ type: 'ticker', text: { en: 'Hi' }, font: 'Brand' })).toEqual(['/b/Brand-400.ttf']);
  });

  it('keeps the registry face without template faces', () => {
    expect(fonts({ type: 'ticker', text: { en: 'Hi' }, font: 'rubik' }, false)).toEqual(['Rubik.ttf']);
  });
});

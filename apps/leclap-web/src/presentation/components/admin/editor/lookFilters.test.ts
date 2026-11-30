import { describe, it, expect } from 'vitest';
import { gradeToFilters } from 'ffmpeg-video-composer/src/editor/presets/looks.ts';
import type { Grade } from '../templateEditorModel';
import { pruneGrade, gradeFilter, lookFilter, combinedLookGradeFilter } from './lookFilters';

describe('white balance grade fields', () => {
  it('prunes temperature and tint at 0 and keeps them otherwise', () => {
    expect(pruneGrade({ temperature: 0, tint: 0 })).toBeUndefined();
    expect(pruneGrade({ temperature: 0.4, tint: 0, contrast: 1 })).toEqual({ temperature: 0.4 });
    expect(pruneGrade({ tint: -0.2 })).toEqual({ tint: -0.2 });
  });

  // The preview's matrix rows: [r, g, b] offsets read back out of the data-URI SVG filter.
  const offsets = (grade: Grade): number[] => {
    const filter = gradeFilter(grade);
    const svg = decodeURIComponent(/url\("data:image\/svg\+xml,([^"#]*)#wb"\)/.exec(filter)?.[1] ?? '');
    const values = (/values="([^"]*)"/.exec(svg)?.[1] ?? '').split(' ').map(Number);

    return [values[4], values[9], values[14]];
  };

  it('previews warm, cool, magenta and green as the engine offsets, grey included', () => {
    const [wr, wg, wb] = offsets({ temperature: 1 });
    const [cr, , cb] = offsets({ temperature: -1 });
    const [mr, mg, mb] = offsets({ tint: 1 });
    const [gr, gg, gb] = offsets({ tint: -1 });

    expect(wr).toBeGreaterThan(0);
    expect(wb).toBeLessThan(0);
    expect(wg).toBeLessThan(0);
    expect(cr).toBeLessThan(0);
    expect(cb).toBeGreaterThan(0);
    expect(mg).toBeLessThan(0);
    expect(mr).toBeGreaterThan(0);
    expect(mb).toBeGreaterThan(0);
    expect(gg).toBeGreaterThan(0);
    expect(gr).toBeLessThan(0);
    expect(gb).toBeLessThan(0);
    expect(gradeFilter({ temperature: 1 })).not.toContain('sepia');
    expect(gradeFilter({ tint: 1 })).not.toContain('hue-rotate(-');
  });

  it('matches the offsets the engine lowers to', () => {
    for (const grade of [{ temperature: 1 }, { temperature: -0.5 }, { tint: 1 }, { temperature: 0.6, tint: -0.4 }]) {
      const value = String(gradeToFilters(grade as never)[0].value);
      const engine = ['r', 'g', 'b'].map((c) => Number(new RegExp(`(?:^|:)${c}m=(-?[\\d.]+)`).exec(value)?.[1]));

      // colorbalance scales its parameters by 0.7: the preview must carry that effective shift, not the raw parameter.
      for (const [i, offset] of offsets(grade).entries()) expect(offset).toBeCloseTo(engine[i] * 0.7, 2);
    }
  });

  it('previews about 21 levels of red for temperature 1, as rendered (not the raw 0.12 parameter, 31 levels)', () => {
    expect(offsets({ temperature: 1 })[0] * 255).toBeGreaterThan(19);
    expect(offsets({ temperature: 1 })[0] * 255).toBeLessThan(23);
  });

  it('adds no filter at 0', () => {
    expect(gradeFilter({ temperature: 0, tint: 0 })).not.toContain('svg');
  });
});

describe('pruneGrade', () => {
  it('drops slider fields at their defaults', () => {
    expect(pruneGrade({ brightness: 0, contrast: 1, saturation: 1.4 })).toEqual({ saturation: 1.4 });
    expect(pruneGrade({ brightness: 0, contrast: 1 })).toBeUndefined();
  });

  it('keeps a meaningful colorBalance and curvesPreset', () => {
    const grade = {
      colorBalance: { shadows: { r: 0.2, g: 0, b: -0.1 } },
      curvesPreset: 'vintage' as const,
    };
    expect(pruneGrade(grade)).toEqual(grade);
  });

  it('drops an all-zero colorBalance', () => {
    expect(
      pruneGrade({ colorBalance: { shadows: { r: 0, g: 0, b: 0 }, midtones: { r: 0, g: 0, b: 0 } } })
    ).toBeUndefined();
  });

  it('drops only the all-zero ranges, keeping the live ones', () => {
    const pruned = pruneGrade({
      colorBalance: { shadows: { r: 0, g: 0, b: 0 }, highlights: { r: 0, g: 0.3, b: 0 } },
    });
    expect(pruned).toEqual({ colorBalance: { highlights: { r: 0, g: 0.3, b: 0 } } });
  });

  it('keeps the grade keys the sliders do not manage (denoise, sharpen, lut)', () => {
    const lut = { url: 'https://example.com/log.cube', strength: 0.8 };
    const grade = { denoise: 0.6, sharpen: 0.4, lut, contrast: 1, saturation: 1.3 };

    expect(pruneGrade(grade)).toEqual({ denoise: 0.6, sharpen: 0.4, lut, saturation: 1.3 });
    expect(pruneGrade({ denoise: 0.6, contrast: 1 })).toEqual({ denoise: 0.6 });
  });

  it('drops an empty curvesPreset', () => {
    // An older descriptor can still carry the empty string the schema no longer accepts.
    const legacy = '' as never;
    expect(pruneGrade({ curvesPreset: legacy })).toBeUndefined();
    expect(pruneGrade({ curvesPreset: legacy, saturation: 2 })).toEqual({ saturation: 2 });
  });
});

describe('gradeFilter / lookFilter', () => {
  it('returns none for empty inputs', () => {
    expect(gradeFilter(undefined)).toBe('none');
    expect(lookFilter(undefined)).toBe('none');
    expect(lookFilter('unknown-look')).toBe('none');
  });

  it('builds a CSS filter from grade fields', () => {
    const css = gradeFilter({ contrast: 1.2, hue: 30 });
    expect(css).toContain('contrast(1.2)');
    expect(css).toContain('hue-rotate(30deg)');
  });
});

describe('LUT look previews', () => {
  const stages = (look: string) => lookFilter(look).match(/[a-z-]+\([^)]*\)/g) ?? [];

  it('cyberpunk tints neutral greys: sepia comes before its hue-rotate', () => {
    const names = stages('cyberpunk').map((stage) => stage.split('(')[0]);
    expect(names).toContain('sepia');
    expect(names.indexOf('sepia')).toBeLessThan(names.indexOf('hue-rotate'));
  });

  it('classic-chrome mutes instead of rotating hue (no violet-pushed blues)', () => {
    const css = lookFilter('classic-chrome');
    expect(css).not.toContain('hue-rotate');
    expect(css).toMatch(/saturate\(0\.[0-9]+\)/);
  });
});

describe('combinedLookGradeFilter', () => {
  it('returns undefined when neither the section nor the whole video is treated', () => {
    expect(combinedLookGradeFilter({}, {})).toBeUndefined();
  });

  it('keeps a section-only treatment identical to the old preview chain', () => {
    const css = combinedLookGradeFilter({ look: 'noir', grade: { contrast: 1.2 } }, {});
    expect(css).toBe([lookFilter('noir'), gradeFilter({ contrast: 1.2 })].join(' '));
  });

  it('applies the whole-video look/grade alone when the section carries none', () => {
    const css = combinedLookGradeFilter({}, { look: 'warm', grade: { saturation: 1.4 } });
    expect(css).toBe([lookFilter('warm'), gradeFilter({ saturation: 1.4 })].join(' '));
  });

  it('chains the whole-video treatment AFTER the section one, mirroring the engine order', () => {
    const css = combinedLookGradeFilter({ look: 'noir' }, { look: 'warm' });
    expect(css).toBe([lookFilter('noir'), lookFilter('warm')].join(' '));
  });
});

describe('lookFilter with a tuned retro look', () => {
  const blur = (css: string) => Number(/blur\(([\d.]+)px\)/.exec(css)?.[1] ?? 0);

  it('keeps the bare preview when nothing is tuned', () => {
    expect(lookFilter('super-8', undefined)).toBe(lookFilter('super-8'));
    expect(lookFilter('vhs', {})).toBe(lookFilter('vhs'));
  });

  it('shows no look at strength 0, and a lighter one below 1', () => {
    expect(lookFilter('old-film', { strength: 0 })).toBe('none');
    expect(lookFilter('old-film', { strength: 0.5 })).toContain('grayscale(0.5)');
  });

  it('follows the old-film tone', () => {
    expect(lookFilter('old-film', { options: { tone: 'cyan' } })).toMatch(/hue-rotate\(1\d\ddeg\)/);
    expect(lookFilter('old-film', { options: { tone: 'mono' } })).toContain('sepia(0)');
  });

  it('follows the super-8 warmth and the vhs bleed', () => {
    expect(lookFilter('super-8', { options: { warmth: 0 } })).toContain('sepia(0)');
    expect(lookFilter('super-8', { options: { warmth: 2 } })).toContain('sepia(0.8)');
    expect(blur(lookFilter('vhs', { options: { bleed: 3 } }))).toBeGreaterThan(
      blur(lookFilter('vhs', { options: { bleed: 0 } }))
    );
  });

  it('leaves a non-retro look as it is', () => {
    expect(lookFilter('teal-orange', { strength: 0.4 })).toBe(lookFilter('teal-orange'));
  });
});

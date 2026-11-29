import { describe, it, expect } from 'vitest';
import { pruneGrade, gradeFilter, lookFilter, combinedLookGradeFilter } from './lookFilters';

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

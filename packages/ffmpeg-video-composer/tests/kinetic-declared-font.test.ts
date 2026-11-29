import { describe, expect, it } from 'vitest';
import { KineticBlockSchema } from '@/schemas/kinetic.schemas';
import { kineticFontFile } from '@/core/kinetic/resolve';
import { validateMotionSystem } from '@/services/motion-validation';
import type { TemplateDescriptor } from '@/schemas/template.schemas';

// A kinetic block names a `global.fonts` family as `"font": "Ubuntu"` or `{ family, weight?, style? }`. Line
// units draw it unmeasured; word and glyph units need a bundled font's advances (kinetic_font_unmeasurable).

const faces = [
  { family: 'Ubuntu', weight: 400, style: 'normal' as const, file: 'Ubuntu-Regular.ttf' },
  { family: 'Ubuntu', weight: 700, style: 'normal' as const, file: 'Ubuntu-Bold.ttf' },
];

function template(font: unknown, unit: string): TemplateDescriptor {
  return {
    global: { orientation: 'landscape', fonts: [{ family: 'Ubuntu', src: 'fonts/Ubuntu-Bold.ttf', weight: 700 }] },
    sections: [
      {
        name: 'card',
        type: 'color_background',
        options: { duration: 2, backgroundColor: '#141416' },
        kinetic: [{ text: { en: 'Hello' }, preset: 'rise', unit, font }],
      },
    ],
  } as unknown as TemplateDescriptor;
}

const codes = (descriptor: TemplateDescriptor) => validateMotionSystem(descriptor).map((error) => error.code);

describe('kinetic font as a declared family', () => {
  it('accepts the { family, weight } form', () => {
    const block = { text: { en: 'x' }, preset: 'rise', font: { family: 'Ubuntu', weight: 700 } };

    expect(KineticBlockSchema.safeParse(block).success).toBe(true);
  });

  it('draws the nearest declared weight', () => {
    expect(kineticFontFile({ family: 'Ubuntu', weight: 700 }, faces)).toBe('Ubuntu-Bold.ttf');
    expect(kineticFontFile('Ubuntu', faces)).toBe('Ubuntu-Regular.ttf');
  });

  it('lets a line unit draw it and refuses word units, which need a bundled font', () => {
    expect(codes(template({ family: 'Ubuntu', weight: 700 }, 'line'))).not.toContain('kinetic_font_unmeasurable');
    expect(codes(template({ family: 'Ubuntu', weight: 700 }, 'word'))).toContain('kinetic_font_unmeasurable');
  });

  it('refuses a family that is neither declared nor bundled, even on a line unit', () => {
    expect(codes(template({ family: 'Nowhere Sans' }, 'line'))).toContain('kinetic_font_unmeasurable');
  });
});

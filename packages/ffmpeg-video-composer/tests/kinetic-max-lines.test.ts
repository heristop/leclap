import { describe, expect, it } from 'vitest';
import { KineticBlockSchema } from '@/schemas/kinetic.schemas';
import { validateMotionSystem } from '@/services/motion-validation';
import type { TemplateDescriptor } from '@/schemas/template.schemas';

// `maxLines` on a kinetic block: copy that wraps onto more lines than the design has room for is refused before
// the render (kinetic_too_many_lines), measured with the font's own advances at `maxWidth`, as it would be laid out.

function template(text: string, extra: Record<string, unknown> = {}): TemplateDescriptor {
  return {
    global: { orientation: 'landscape' },
    sections: [
      {
        name: 'card',
        type: 'color_background',
        options: { duration: 2, backgroundColor: '#141416' },
        kinetic: [
          { text: { en: text }, preset: 'cascade', font: 'oswald', size: 64, maxWidth: 864, maxLines: 1, ...extra },
        ],
      },
    ],
  } as unknown as TemplateDescriptor;
}

const codes = (descriptor: TemplateDescriptor) => validateMotionSystem(descriptor).map((error) => error.code);

describe('kinetic maxLines', () => {
  it('accepts a whole number of lines', () => {
    const block = { text: { en: 'x' }, preset: 'rise', maxLines: 2 };

    expect(KineticBlockSchema.safeParse(block).success).toBe(true);
    expect(KineticBlockSchema.safeParse({ ...block, maxLines: 0 }).success).toBe(false);
  });

  it('refuses copy that wraps past the lines it may take, naming the count', () => {
    const errors = validateMotionSystem(template('MAKE ADD TO CART OBVIOUS ON EVERY PRODUCT PAGE'));
    const error = errors.find((entry) => entry.code === 'kinetic_too_many_lines');

    expect(error).toMatchObject({ path: 'sections[0].kinetic[0].text.en' });
    expect(error?.message).toMatch(/2 lines.*1/);
  });

  it('lets copy that fits through, and a block without maxLines wrap freely', () => {
    expect(codes(template('MAKE ADD TO CART OBVIOUS'))).not.toContain('kinetic_too_many_lines');
    expect(codes(template('MAKE ADD TO CART OBVIOUS ON EVERY PRODUCT PAGE', { maxLines: 2 }))).not.toContain(
      'kinetic_too_many_lines'
    );
    expect(codes(template('MAKE ADD TO CART OBVIOUS ON EVERY PRODUCT PAGE', { maxLines: undefined }))).not.toContain(
      'kinetic_too_many_lines'
    );
  });

  it('measures the copy as drawn: variables filled in and the section case applied', () => {
    const long = 'MAKE ADD TO CART OBVIOUS ON EVERY PRODUCT PAGE';
    const withVariable = template('{{ HEADLINE }}');
    (withVariable.global as Record<string, unknown>).variables = { HEADLINE: long };

    expect(codes(withVariable)).toContain('kinetic_too_many_lines');

    const lower = template('make add to cart obvious on every');
    const upper = template('make add to cart obvious on every');
    const [card] = upper.sections as Array<{ options: Record<string, unknown> }>;
    card.options.upperCase = true;

    expect(codes(lower)).not.toContain('kinetic_too_many_lines');
    expect(codes(upper)).toContain('kinetic_too_many_lines');
  });
});

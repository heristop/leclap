import { describe, it, expect } from 'vitest';
import { templateDescriptorJsonSchema, type TemplateDescriptor } from '@/schemas/template.schemas';
import { expandRepeats } from '@/core/repeat';
import { expandSectionsSafe } from '@/core/expand-sections';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';
import { GraphicSchema } from '@/schemas/graphics.schemas';
import { BaseSectionSchema, InputSchema } from '@/schemas/section.schemas';
import { GlobalAnimationSchema } from '@/schemas/global.schemas';

// `$when` on the elements of a section (graphics, inputs, filters) and on global.animations: the gate of a
// section (core/section-when.ts), evaluated in the same repeat pass, with the element's path in its findings.

type Bag = Record<string, unknown>;

const fields = {
  price: { type: 'text' },
  tier: { type: 'text' },
  rows: {
    type: 'list',
    items: { type: 'object', properties: { name: { type: 'text' }, price: { type: 'text' } } },
  },
};

const badge = { type: 'flash', id: 'badge', $when: 'price' };
const plain = { type: 'bars' };

function template(sections: Bag[], global: Bag = {}): TemplateDescriptor {
  return {
    global: { fields, ...global },
    sections: [{ name: 'intro', type: 'color_background' }, ...sections],
  } as unknown as TemplateDescriptor;
}

function card(extra: Bag): Bag {
  return { name: 'card', type: 'color_background', options: { duration: 2 }, ...extra };
}

function sectionsOf(descriptor: unknown): Bag[] {
  return (descriptor as { sections: Bag[] }).sections;
}

function expanded(descriptor: TemplateDescriptor, values?: Record<string, unknown>): Bag[] {
  const result = expandSectionsSafe(descriptor, values);

  expect(result.ok).toBe(true);

  return result.ok ? sectionsOf(result.data) : [];
}

function failure(descriptor: TemplateDescriptor, values?: Record<string, unknown>): Bag {
  const result = expandSectionsSafe(descriptor, values);

  expect(result.ok).toBe(false);

  return result.ok ? {} : (result.error as unknown as Bag);
}

describe('element $when', () => {
  it('keeps a top-level graphic whose field is set, without its gate, and drops it when the field is empty', () => {
    const descriptor = template([card({ graphics: [plain, badge] })]);
    const kept = expanded(descriptor, { price: '9 €' })[1];

    expect(kept.graphics).toEqual([plain, { type: 'flash', id: 'badge' }]);

    expect(expanded(descriptor, { price: '' })[1].graphics).toEqual([plain]);
    expect(expanded(descriptor, {})[1].graphics).toEqual([plain]);
  });

  it('applies negated and equality tests', () => {
    const descriptor = template([
      card({
        graphics: [
          { type: 'flash', $when: '!price' },
          { type: 'bars', $when: 'tier=gold' },
          { type: 'wipe', $when: ['price', 'tier=gold'] },
        ],
      }),
    ]);

    expect(expanded(descriptor, { tier: 'gold' })[1].graphics).toEqual([{ type: 'flash' }, { type: 'bars' }]);
    expect(expanded(descriptor, { price: '9', tier: 'gold' })[1].graphics).toEqual([
      { type: 'bars' },
      { type: 'wipe' },
    ]);
    expect(expanded(descriptor, { price: '9', tier: 'silver' })[1].graphics).toEqual([]);
  });

  it('gates an input and a filter', () => {
    const descriptor = template([
      card({
        inputs: [
          { name: 'logo', url: 'logo.png', type: 'image' },
          { name: 'sticker', url: 'sticker.png', type: 'image', $when: 'price' },
        ],
        filters: [
          { type: 'drawtext', values: { text: 'hi' } },
          { type: 'drawtext', values: { text: '{{ price }}' }, $when: 'price' },
        ],
      }),
    ]);
    const without = expanded(descriptor, {})[1];

    expect((without.inputs as Bag[]).map((input) => input.name)).toEqual(['logo']);
    expect(without.filters as Bag[]).toHaveLength(1);

    const withPrice = expanded(descriptor, { price: '9' })[1];

    expect((withPrice.inputs as Bag[]).map((input) => input.name)).toEqual(['logo', 'sticker']);
    expect(withPrice.filters as Bag[]).toHaveLength(2);
    expect(JSON.stringify(withPrice)).not.toContain('$when');
  });

  it('gates global.animations', () => {
    const descriptor = template([card({})], {
      animations: [{ url: 'a.webp' }, { url: 'b.webp', $when: 'price' }],
    });
    const global = (data: unknown) => (data as { global: { animations: Bag[] } }).global.animations;
    const without = expandSectionsSafe(descriptor, {});
    const withPrice = expandSectionsSafe(descriptor, { price: '9' });

    expect(without.ok && global(without.data)).toEqual([{ url: 'a.webp' }]);
    expect(withPrice.ok && global(withPrice.data)).toEqual([{ url: 'a.webp' }, { url: 'b.webp' }]);
  });

  it('keeps a different graphic in each repeat copy, by its item', () => {
    const descriptor = template([
      card({
        name: 'row_{{ item.name }}',
        repeat: { over: 'rows' },
        graphics: [
          { type: 'flash', $when: 'item.price' },
          { type: 'bars', $when: '!item.price' },
        ],
      }),
    ]);
    const { descriptor: out, errors } = expandRepeats(
      descriptor,
      { rows: [{ name: 'a', price: '9' }, { name: 'b' }] } as never,
      {}
    );
    const copies = sectionsOf(out).slice(1);

    expect(errors).toEqual([]);
    expect(copies.map((copy) => copy.name)).toEqual(['row_a', 'row_b']);
    expect(copies.map((copy) => copy.graphics)).toEqual([[{ type: 'flash' }], [{ type: 'bars' }]]);
  });

  it('leaves the element of an inline partial section naming a partial variable to the partial pass', () => {
    const partial = {
      type: 'partial',
      prefix: 'end_',
      variables: { logoBeat: 'brand.png' },
      sections: [
        card({
          graphics: [
            { type: 'flash', $when: 'logoBeat' },
            { type: 'bars', $when: 'price' },
          ],
        }),
      ],
    };
    const { descriptor, errors } = expandRepeats(template([partial]), {}, {});
    const inner = (sectionsOf(descriptor)[1].sections as Bag[])[0];

    expect(errors).toEqual([]);
    expect(inner.graphics).toEqual([{ type: 'flash', $when: 'logoBeat' }]);
  });

  it('reports an unknown name on a top-level element with a suggestion, and drops it', () => {
    const { descriptor, errors } = expandRepeats(
      template([card({ graphics: [plain, { type: 'flash', $when: 'prise' }] })]),
      {},
      {}
    );

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'section_when_unknown',
      path: 'sections[1].graphics[1].$when',
      suggestion: 'price',
    });
    expect(sectionsOf(descriptor)[1].graphics).toEqual([plain]);
  });

  it('reports an unknown name on a global animation', () => {
    const { errors } = expandRepeats(template([card({})], { animations: [{ url: 'a.webp', $when: 'tire' }] }), {}, {});

    expect(errors[0]).toMatchObject({ code: 'section_when_unknown', path: 'global.animations[0].$when' });
  });

  it('keeps both branches when validating without content', () => {
    const descriptor = template([
      card({
        graphics: [
          { type: 'flash', $when: 'price' },
          { type: 'bars', $when: '!price' },
        ],
      }),
      card({
        name: 'row',
        repeat: { over: 'rows' },
        graphics: [
          { type: 'flash', $when: 'item.price' },
          { type: 'bars', $when: '!item.price' },
        ],
      }),
    ]);
    const sections = expanded(descriptor);

    expect(sections[1].graphics).toEqual([{ type: 'flash' }, { type: 'bars' }]);
    expect(sections[2].graphics).toEqual([{ type: 'flash' }, { type: 'bars' }]);
  });

  it('refuses a malformed element gate', () => {
    for (const gate of [[], [3], 'a b']) {
      const { errors } = expandRepeats(template([card({ filters: [{ type: 'fade', $when: gate }] })]), {}, {});

      expect(errors[0]).toMatchObject({ code: 'section_when_invalid', path: 'sections[1].filters[0].$when' });
    }
  });

  it('leaves the elements of a registered partial definition alone', () => {
    const descriptor = template([], {}) as unknown as Bag;
    const definition = {
      name: 'bumper',
      sections: [card({ graphics: [{ type: 'flash', $when: 'logoBeat' }] })],
    };
    const { descriptor: out, errors } = expandRepeats(
      { ...descriptor, partials: [definition] } as unknown as TemplateDescriptor,
      {},
      {}
    );
    const kept = ((out as unknown as { partials: Bag[] }).partials[0].sections as Bag[])[0];

    expect(errors).toEqual([]);
    expect(kept.graphics).toEqual([{ type: 'flash', $when: 'logoBeat' }]);
  });

  it('accepts $when on graphics, inputs, filters and global animations in the schema', () => {
    const result = new BaseTemplateValidator().validateTemplate(
      template(
        [
          card({
            graphics: [{ type: 'flash', $when: 'price' }],
            inputs: [{ name: 'logo', url: 'logo.png', type: 'image', $when: ['price'] }],
            filters: [{ type: 'fade', $when: '!price' }],
          }),
        ],
        { animations: [{ url: 'a.webp', $when: 'tier=gold' }] }
      )
    );

    expect(JSON.stringify(result.errors ?? [])).not.toContain('$when');
  });

  it('types $when on each element schema like the section one', () => {
    const section = BaseSectionSchema.shape.$when;

    for (const graphic of [
      { type: 'flash', $when: 'price' },
      { type: 'impact', $when: ['price'] },
      { type: 'fx', effect: 'sheen', $when: '!price' },
    ]) {
      expect(GraphicSchema.safeParse(graphic).success).toBe(true);
    }

    expect(GraphicSchema.safeParse({ type: 'flash', $when: [] }).success).toBe(false);
    expect(GlobalAnimationSchema.safeParse({ url: 'a.webp', $when: 'price' }).success).toBe(true);
    expect(GlobalAnimationSchema.safeParse({ url: 'a.webp', $when: Array(9).fill('price') }).success).toBe(false);
    expect(InputSchema.safeParse({ name: 'logo', $when: 'price' }).data).toHaveProperty('$when', 'price');

    const filters = BaseSectionSchema.shape.filters.unwrap().element;

    expect(filters.safeParse({ type: 'fade', $when: 'price' }).data).toHaveProperty('$when', 'price');
    expect(section.safeParse(['a', 'b']).success).toBe(true);

    const json = JSON.stringify(templateDescriptorJsonSchema);

    expect(json.match(/"\$when"/g)?.length ?? 0).toBeGreaterThan(10);
  });
});

describe('a time reference to a gated element', () => {
  const descriptor = template([
    card({
      graphics: [
        { type: 'flash', id: 'badge', $when: 'price' },
        { type: 'bars', at: 'badge.end' },
      ],
    }),
  ]);

  it('resolves while the element is kept', () => {
    expect(expanded(descriptor, { price: '9' })[1].graphics).toHaveLength(2);
  });

  it('is refused, naming the dropped element and its gate, once the gate drops it', () => {
    expect(failure(descriptor, {})).toMatchObject({
      code: 'when_reference_dropped',
      path: 'sections[1].graphics[1].at',
    });
    expect(String(failure(descriptor, {}).message)).toMatch(/badge.*graphics\[0\].*price/);
  });

  it('resolves to another element of the same id that the gate keeps', () => {
    const variants = template([
      card({
        graphics: [
          { type: 'flash', id: 'badge', $when: 'price' },
          { type: 'wipe', id: 'badge', $when: '!price' },
          { type: 'bars', at: 'badge.end' },
        ],
      }),
    ]);

    expect(expanded(variants, {})[1].graphics).toEqual([
      { type: 'wipe', id: 'badge' },
      { type: 'bars', at: 'badge.end' },
    ]);
  });
});

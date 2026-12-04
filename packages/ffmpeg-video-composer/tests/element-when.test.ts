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

describe('a map or matte reference to a gated input', () => {
  const logo = { name: 'logo', url: 'logo.png', type: 'image' };
  const sticker = { name: 'sticker', url: 'sticker.png', type: 'image', $when: 'price' };
  const overlay = (inputs: string[], filters: Bag[] = []) => ({ inputs, outputs: ['out'], filters });

  function errorsOf(section: Bag, values: Record<string, unknown> = {}, options = {}): Bag[] {
    return expandRepeats(template([card(section)]), values as never, options).errors as unknown as Bag[];
  }

  it('refuses a raw input index in a map of a section that gates an input, kept or dropped, even lenient', () => {
    const section = { inputs: [logo, sticker], maps: [overlay(['@video', '2:v'])] };

    for (const [values, options] of [
      [{ price: '9' }, {}],
      [{}, {}],
      [{}, { lenient: true }],
    ] as const) {
      const errors = errorsOf(section, values, options);

      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({ code: 'when_input_raw_ref', path: 'sections[1].maps[0].inputs[1]' });
      expect(String(errors[0].message)).toContain('2:v');
      expect(String(errors[0].hint)).toContain('@name');
    }
  });

  it('refuses the bare and audio raw forms and a raw pad inside a map filter', () => {
    const section = {
      inputs: [logo, sticker],
      maps: [
        overlay(['2', '1:a']),
        overlay(
          ['@logo'],
          [
            { type: 'overlay', value: '[3:v]' },
            { type: 'amix', values: { inputs: '[1:a]' } },
          ]
        ),
      ],
    };

    expect(errorsOf(section, { price: '9' }).map((error) => error.path)).toEqual([
      'sections[1].maps[0].inputs[0]',
      'sections[1].maps[0].inputs[1]',
      'sections[1].maps[1].filters[0].value',
      'sections[1].maps[1].filters[1].values.inputs',
    ]);
  });

  it('refuses every label that starts with an input index, and such a pad in a map filter', () => {
    const section = {
      inputs: [logo, sticker],
      maps: [overlay(['2:0', '2:V', '2:v:0', '2:m:language:eng'], [{ type: 'overlay', value: '[2:0]' }])],
    };

    expect(errorsOf(section, { price: '9' }).map((error) => error.path)).toEqual([
      'sections[1].maps[0].inputs[0]',
      'sections[1].maps[0].inputs[1]',
      'sections[1].maps[0].inputs[2]',
      'sections[1].maps[0].inputs[3]',
      'sections[1].maps[0].filters[0].value',
    ]);
  });

  it('reads drawn text in a map filter as copy, not as a pad or an @name', () => {
    const section = {
      inputs: [logo, sticker],
      maps: [overlay(['@logo'], [{ type: 'drawtext', values: { text: 'Step [1] by @sticker' } }])],
    };

    expect(errorsOf(section)).toEqual([]);
  });

  it('reports a raw index once in a repeated inline partial, gated before and after its fill', () => {
    const partial = {
      type: 'partial',
      prefix: 'p',
      repeat: { over: 'rows' },
      variables: { mark: 'x' },
      sections: [card({ inputs: [logo, { ...sticker, $when: 'mark' }], maps: [overlay(['2:v'])] })],
    };
    const { errors } = expandRepeats(template([partial]), { rows: [{ name: 'a' }] } as never, {});

    expect(errors.map((error) => [error.code, error.path])).toEqual([
      ['when_input_raw_ref', 'sections[1].sections[0].maps[0].inputs[0]'],
    ]);
  });

  it('keeps raw input indexes in a section without a gated input', () => {
    const descriptor = template([card({ inputs: [logo], maps: [overlay(['1:v', '2:v'])] })]);
    const { descriptor: out, errors } = expandRepeats(descriptor, {}, {});

    expect(errors).toEqual([]);
    expect(out).toBe(descriptor);
  });

  it('refuses @name of a dropped input in a map, naming the input and its gate', () => {
    const section = {
      inputs: [logo, sticker],
      maps: [overlay(['@video', '@logo']), overlay(['@sticker'], [{ type: 'overlay', value: 'x=0[@sticker]' }])],
    };
    const errors = errorsOf(section);

    expect(errors.map((error) => [error.code, error.path])).toEqual([
      ['when_reference_dropped', 'sections[1].maps[1].inputs[0]'],
      ['when_reference_dropped', 'sections[1].maps[1].filters[0].value'],
    ]);
    expect(String(errors[0].message)).toMatch(/sticker.*inputs\[1\].*price/);
    expect(errorsOf(section, { price: '9' })).toEqual([]);
  });

  it('resolves @name to a kept input of the same name', () => {
    const section = {
      inputs: [
        { ...sticker, url: 'a.png' },
        { ...sticker, url: 'b.png', $when: '!price' },
      ],
      maps: [overlay(['@sticker'])],
    };

    expect(errorsOf(section)).toEqual([]);
  });

  it('refuses a track matte naming a dropped input', () => {
    const matte = { name: 'matte', url: 'm.png', type: 'image', $when: 'price' };
    const masked = { ...logo, options: { mask: { layer: 'matte' } } };
    const errors = errorsOf({ inputs: [matte, masked] });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'when_reference_dropped',
      path: 'sections[1].inputs[1].options.mask.layer',
    });
    expect(String(errors[0].message)).toMatch(/matte.*inputs\[0\].*price/);
  });
});

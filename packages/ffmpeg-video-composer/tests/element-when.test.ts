import { describe, it, expect } from 'vitest';
import { templateDescriptorJsonSchema, type TemplateDescriptor } from '@/schemas/template.schemas';
import { expandRepeats } from '@/core/repeat';
import { expandSectionsSafe } from '@/core/expand-sections';
import { assertEffectsResolved } from '@/core/assert-effects-resolved';
import { resolveBuildFormat, resolveFormat } from '@/core/formats/resolve';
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

    // A map filter's text is not read for `@name`: the engine resolves it in maps[].inputs only.
    expect(errors.map((error) => [error.code, error.path])).toEqual([
      ['when_reference_dropped', 'sections[1].maps[1].inputs[0]'],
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

describe('an element gate inside an inline partial, through the effects guard', () => {
  const inline = (extra: Bag) => ({
    type: 'partial',
    name: 'p',
    ...extra,
    sections: [
      card({
        graphics: [
          { type: 'flash', id: 'b', $when: 'price' },
          { type: 'bars', $when: 'tone' },
        ],
      }),
    ],
  });

  it('reads a content gate on an element as authored, with or without partial variables', () => {
    for (const extra of [{ variables: { tone: 'x' } }, {}]) {
      const descriptor = template([inline(extra)]);

      expect(() => assertEffectsResolved(descriptor)).not.toThrow();
    }
  });

  it('still fills an element gate on a partial variable', () => {
    const descriptor = template([inline({ variables: { tone: '' } })]);

    expect(() => assertEffectsResolved(descriptor)).not.toThrow();
  });
});

describe('raw index hints', () => {
  const sticker = { name: 'sticker', url: 'sticker.png', type: 'image', $when: 'price' };

  function hintsOf(maps: Bag[]): Bag[] {
    return expandRepeats(template([card({ inputs: [sticker], maps })]), { price: '9' } as never, {})
      .errors as unknown as Bag[];
  }

  it('names @video for the main clip', () => {
    const [video, audio] = hintsOf([{ inputs: ['0:v', '0:a'], outputs: ['o'] }]);

    expect(String(video.hint)).toContain('@video');
    expect(String(audio.hint)).toContain('@video');
  });

  it('routes a raw pad of a map filter through maps[].inputs, since @name is not resolved there', () => {
    const [found] = hintsOf([{ inputs: ['@sticker'], outputs: ['o'], filters: [{ type: 'overlay', value: '[1]' }] }]);

    expect(found.path).toBe('sections[1].maps[0].filters[0].value');
    expect(String(found.hint)).toMatch(/maps\[\]\.inputs/);
    expect(String(found.hint)).toMatch(/gate the whole section/);
  });
});

describe('a gate finding inside a repeat copy', () => {
  it('names the item the copy was made from', () => {
    const descriptor = template([
      card({
        name: 'row_{{ item.name }}',
        repeat: { over: 'rows' },
        graphics: [
          { type: 'flash', id: 'badge', $when: 'item.price' },
          { type: 'bars', at: 'badge.end' },
        ],
      }),
    ]);
    const { errors } = expandRepeats(descriptor, { rows: [{ name: 'a', price: '9' }, { name: 'b' }] } as never, {});

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: 'when_reference_dropped', path: 'sections[1].graphics[1].at' });
    expect(errors[0].message).toMatch(/\(item rows\[1\]\)$/);
  });
});

describe('an assertion target and a gated element', () => {
  const gated = [
    { type: 'flash', id: 'badge', $when: 'price' },
    { type: 'bars', id: 'bars' },
  ];

  function errorsOf(assert: Bag[], values: Record<string, unknown>): Bag[] {
    return expandRepeats(template([card({ graphics: gated, assert })]), values as never, {}).errors as unknown as Bag[];
  }

  it('refuses an id the gate dropped', () => {
    const errors = errorsOf([{ visibleBy: { target: 'badge', at: 1 } }, { before: ['bars', 'badge'] }], {});

    expect(errors.map((error) => [error.code, error.path])).toEqual([
      ['when_reference_dropped', 'sections[1].assert[0].visibleBy.target'],
      ['when_reference_dropped', 'sections[1].assert[1].before[1]'],
    ]);
    expect(errorsOf([{ visibleBy: { target: 'badge', at: 1 } }], { price: '9' })).toEqual([]);
  });

  it('refuses a positional target in a list with a gated entry, kept or not', () => {
    for (const values of [{}, { price: '9' }]) {
      const errors = errorsOf([{ inFrame: 'graphics[1]' }, { inFrame: 'filters[0]' }], values);

      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({ code: 'when_index_ref', path: 'sections[1].assert[0].inFrame' });
      expect(String(errors[0].hint)).toMatch(/id/);
    }
  });
});

describe('formats and gated elements', () => {
  const descriptor = (formats: Bag, sections?: Bag[]) =>
    ({
      ...template(sections ?? [card({ graphics: [{ type: 'flash', id: 'badge', $when: 'price' }] })]),
      formats,
    }) as unknown as TemplateDescriptor;
  const byId = (section: string, id: string) => ({
    portrait: { sections: { [section]: { graphics: { byId: { [id]: { at: 1 } } } } } },
  });

  function built(template: TemplateDescriptor, values: Record<string, unknown>): Bag[] {
    const result = expandSectionsSafe(template, values);

    expect(result.ok).toBe(true);

    return sectionsOf(resolveBuildFormat(result.ok ? result.data : template, 'portrait'));
  }

  it('skips a byId patch of an element the gate dropped, and patches it when kept', () => {
    expect(built(descriptor(byId('card', 'badge')), { price: '' })[1].graphics).toEqual([]);
    expect(built(descriptor(byId('card', 'badge')), { price: '9' })[1].graphics).toEqual([
      { type: 'flash', id: 'badge', at: 1 },
    ]);
  });

  it('still refuses an id the section never had', () => {
    expect(() => built(descriptor(byId('card', 'ghost')), { price: '' })).toThrow(/No id "ghost"/);
  });

  it('skips a byId patch of an element a repeat copy dropped', () => {
    const rows = card({
      name: 'row_{{ item.name }}',
      repeat: { over: 'rows' },
      graphics: [{ type: 'flash', id: 'badge', $when: 'item.price' }],
    });
    const sections = built(descriptor(byId('row_b', 'badge'), [rows]), {
      rows: [{ name: 'a', price: '9' }, { name: 'b' }],
    });

    expect(sections.map((section) => section.graphics)).toEqual([undefined, [{ type: 'flash', id: 'badge' }], []]);
  });

  const patchOf = (section: string) => ({ portrait: { sections: { [section]: { options: { duration: 3 } } } } });
  const sting = {
    id: 'sting',
    sections: [{ name: 'sting_clip', type: 'color_background', options: { duration: 1 } }],
  };

  it('skips a section patch of a section its gate dropped, and patches it when kept', () => {
    const gated = descriptor(patchOf('card'), [card({ $when: 'price' })]);

    expect(built(gated, { price: '' }).map((section) => section.name)).toEqual(['intro']);
    expect(built(gated, { price: '9' })[1].options).toEqual({ duration: 3 });
  });

  it('skips a section patch of a section a gated partial ref would have expanded to', () => {
    const ref = { type: 'partial', ref: 'sting', $when: 'price' };
    const gated = { ...descriptor(patchOf('sting_clip'), [ref]), partials: [sting] } as unknown as TemplateDescriptor;

    expect(built(gated, { price: '' }).map((section) => section.name)).toEqual(['intro']);
    expect(built(gated, { price: '9' })[1]).toMatchObject({ name: 'sting_clip', options: { duration: 3 } });
  });

  it('skips the patch under the prefix a gated partial ref gives its sections', () => {
    const ref = { type: 'partial', ref: 'sting', prefix: 'end_', $when: 'price' };
    const gated = {
      ...descriptor(patchOf('end_sting_clip'), [ref]),
      partials: [sting],
    } as unknown as TemplateDescriptor;

    expect(built(gated, { price: '' }).map((section) => section.name)).toEqual(['intro']);
  });

  it('keeps the patch of a section named like a dropped alternative', () => {
    const branches = [card({ $when: 'tier=a' }), card({ $when: 'tier=b' })];
    const gated = descriptor(patchOf('card'), branches);

    expect(built(gated, { tier: 'a' })[1]).toMatchObject({ name: 'card', options: { duration: 3 } });
    expect(built(gated, { tier: 'b' })[1]).toMatchObject({ name: 'card', options: { duration: 3 } });
    expect(built(gated, { tier: 'c' }).map((section) => section.name)).toEqual(['intro']);
  });

  it('keeps the patch of a partial section a second, kept ref still renders', () => {
    const refs = [
      { type: 'partial', ref: 'sting', $when: 'price' },
      { type: 'partial', ref: 'sting' },
    ];
    const gated = { ...descriptor(patchOf('sting_clip'), refs), partials: [sting] } as unknown as TemplateDescriptor;

    expect(built(gated, { price: '' })[1]).toMatchObject({ name: 'sting_clip', options: { duration: 3 } });
  });

  it('charges the expansion budget for the sections a dropped partial ref would have expanded to', () => {
    // Ten levels of ten refs each: 10^10 sections if walked in full, never expanded since the gate drops the ref.
    const fanOut = Array.from({ length: 10 }, (_, level) => ({
      id: `p${level}`,
      sections:
        level === 9
          ? [{ name: 'leaf', type: 'color_background', options: { duration: 1 } }]
          : Array.from({ length: 10 }, () => ({ type: 'partial', ref: `p${level + 1}` })),
    }));
    const gated = {
      ...descriptor(patchOf('leaf'), [{ type: 'partial', ref: 'p0', $when: 'price' }]),
      partials: fanOut,
    } as unknown as TemplateDescriptor;

    expect(failure(gated, { price: '' })).toMatchObject({ code: 'partial_variables_too_large', path: 'sections[1]' });
  });

  it('still refuses a section patch naming a section that never existed', () => {
    const gated = descriptor(patchOf('ghost'), [card({ $when: 'price' })]);

    expect(() => built(gated, { price: '' })).toThrow(/No section "ghost"/);
  });

  it('refuses $when inside a format override', () => {
    const replaced = descriptor({
      portrait: { sections: { card: { graphics: [{ type: 'flash', $when: 'price' }] } } },
    });
    const result = expandSectionsSafe(replaced, { price: '' });
    const issues = resolveFormat(result.ok ? result.data : replaced, 'portrait').issues;

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      code: 'when_in_format',
      path: 'formats.portrait.sections.card.graphics[0].$when',
    });
    expect(String(issues[0].hint)).toMatch(/template itself/);

    const validated = new BaseTemplateValidator().validateTemplate(replaced);

    expect((validated.errors ?? []).map((error) => error.code)).toContain('when_in_format');
  });
});

describe('an element gate inside a registered partial definition', () => {
  it('is the partial-variable gate, so a declared field name there is partial_when_unknown', () => {
    const definition = {
      id: 'bump',
      variables: { tone: 'x' },
      sections: [card({ graphics: [{ type: 'flash', $when: 'price' }] })],
    };
    const descriptor = { ...template([{ type: 'partial', ref: 'bump' }]), partials: [definition] };

    expect(failure(descriptor as unknown as TemplateDescriptor, { price: '9' })).toMatchObject({
      code: 'partial_when_unknown',
    });
  });
});

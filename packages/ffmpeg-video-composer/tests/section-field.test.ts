import { describe, expect, it } from 'vitest';
import { coerceFieldValue } from '@/core/fields';
import { expandSectionsSafe } from '@/core/expand-sections';
import { contentJsonSchema } from '@/services/content-schema';

// A `section` field holds one template section the content gives, placed only where the template opens a
// `{ "$section": "<path>" }` slot. The value is checked by the section schema and by the content rules: it is a
// plain section (no partial, no nested sections, no repeat), with no gate, no placeholder and no remote url.

type Bag = Record<string, any>;

const field = { name: 'extra', type: 'section' as const };
const TITLE: Bag = {
  name: 'note',
  type: 'color_background',
  options: { duration: 2, backgroundColor: '#101010' },
  titleCard: { headline: { en: 'A word' } },
};

const reason = (raw: unknown): string => {
  const coerced = coerceFieldValue(field, raw);

  if (coerced.ok) throw new Error('expected a refusal');

  return coerced.reason;
};

describe('section field: the value', () => {
  it('takes a plain section as it is given', () => {
    expect(coerceFieldValue(field, TITLE)).toEqual({ ok: true, value: TITLE });
  });

  it('refuses what is not an object', () => {
    expect(reason('note')).toMatch(/expected a section/);
  });

  it('refuses structure: a partial, nested sections, a repeat', () => {
    expect(reason({ type: 'partial', ref: 'evidence-cards' })).toMatch(/partial/);
    expect(reason({ ...TITLE, sections: [] })).toMatch(/sections/);
    expect(reason({ ...TITLE, repeat: { over: 'viewports' } })).toMatch(/repeat/);
  });

  it('refuses a gate and a placeholder, which a later pass would read', () => {
    expect(reason({ ...TITLE, $when: 'ticket' })).toMatch(/\$when/);
    expect(reason({ ...TITLE, titleCard: { headline: { en: '{{ ticket }}' } } })).toMatch(/placeholder/);
  });

  it('refuses a remote url: the content reads local files only', () => {
    expect(
      reason({ ...TITLE, type: 'image_background', options: { duration: 2 }, url: 'https://x.test/a.png' })
    ).toMatch(/remote/);
  });

  it('refuses a section the section schema refuses, at the path inside the value', () => {
    const coerced = coerceFieldValue(field, { ...TITLE, options: { duration: 'soon', backgroundColor: '#101010' } });

    expect(coerced).toMatchObject({ ok: false, path: 'extra.options.duration' });
  });

  it('is an object with a type in the content schema', () => {
    const schema = contentJsonSchema({ global: { fields: { extra: { ...field, description: 'One section.' } } } });

    expect((schema.properties as Bag).extra).toMatchObject({
      type: 'object',
      required: ['type'],
      properties: { type: { type: 'string' } },
      description: 'One section.',
    });
  });
});

describe('section field: the $section slot', () => {
  const bg = (name: string): Bag => ({
    name,
    type: 'color_background',
    options: { duration: 1, backgroundColor: '#000000' },
  });
  const template: Bag = {
    global: {
      orientation: 'landscape',
      fields: {
        extras: {
          type: 'list',
          items: { type: 'object', properties: { at: { type: 'text', default: 'end' }, section: { type: 'section' } } },
        },
      },
    },
    sections: [
      bg('intro'),
      {
        $when: 'extras.0',
        type: 'partial',
        prefix: 'x{{ entry.index }}_',
        repeat: { over: 'extras', as: 'entry' },
        sections: [{ $when: ['entry.at=end', 'entry.section'], $section: 'entry.section' }],
      },
      bg('outro'),
    ],
  };
  const names = (values?: Bag): string[] => {
    const result = expandSectionsSafe(template, values);

    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

    return (result.data as Bag).sections.map((section: Bag) => section.name);
  };

  it('puts each given section in its place, in order, and drops a slot with no value', () => {
    const extras = [{ section: bg('one') }, { at: 'intro', section: bg('skipped') }, {}, { section: bg('two') }];

    expect(names({ extras })).toEqual(['intro', 'x0_one', 'x3_two', 'outro']);
  });

  it('leaves the sections as they were without a value', () => {
    expect(names({})).toEqual(['intro', 'outro']);
  });

  it('refuses a slot that names neither a repeat scope nor a declared field', () => {
    const result = expandSectionsSafe(
      { ...template, sections: [bg('intro'), { $section: 'nothing.section' }] },
      { extras: [] }
    );

    expect(result).toMatchObject({ ok: false, error: { code: 'section_slot_unknown' } });
  });
});

import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { resolveFields, probeValue } from '@/core/fields';
import { TemplateValidator } from '@/services/TemplateValidator';

// A dotted reference into a declared list or object field (`{{ intro.headline }}`, `{{ viewports.0.trim }}`):
// with no value at that path it is never drawn as its literal placeholder, and validating without values gives a
// list or an object field a stand-in of its shape, so a numeric slot it fills still validates.

type Bag = Record<string, unknown>;

const fields = {
  intro: {
    type: 'object',
    required: true,
    properties: { headline: { type: 'text', required: true }, kind: { type: 'text' }, hold: { type: 'number' } },
  },
  viewports: {
    type: 'list',
    items: { type: 'object', properties: { name: { type: 'text', required: true } } },
    default: [{ name: 'desktop' }],
  },
};
const section = (text: string): Bag => ({
  type: 'color_background',
  name: 'a',
  options: { backgroundColor: '#000000', duration: 1 },
  text,
});

function resolved(text: string) {
  const result = resolveFields({ global: { fields }, sections: [section(text)] }, { intro: { headline: 'Hello' } });

  return {
    text: (result.descriptor.sections[0] as Bag).text,
    codes: result.issues.map((issue) => issue.code),
  };
}

describe('a dotted reference with no value at its path', () => {
  it('writes nothing for an optional text property left out', () => {
    expect(resolved('{{ intro.kind }}: {{ intro.headline }}')).toEqual({ text: ': Hello', codes: [] });
  });

  it('writes nothing as a whole string for an optional text property left out', () => {
    expect(resolved('{{ intro.kind }}')).toEqual({ text: '', codes: [] });
  });

  it('reports a misspelt key as field_unknown_key, naming the nearest one', () => {
    const result = resolveFields(
      { global: { fields }, sections: [section('{{ intro.headlin }}')] },
      { intro: { headline: 'Hello' } }
    );

    expect(result.issues).toEqual([expect.objectContaining({ code: 'field_unknown_key', suggestion: 'headline' })]);
  });

  it('reports an index past the end of the list as field_missing_required', () => {
    expect(resolved('VP {{ viewports.5.name }}').codes).toEqual(['field_missing_required']);
  });

  it('reports an optional property that is not text as field_missing_required', () => {
    expect(resolved('{{ intro.hold }}').codes).toEqual(['field_missing_required']);
  });
});

describe('validating without values', () => {
  const bg = (name: string, duration: unknown): Bag => ({
    type: 'color_background',
    name,
    options: { backgroundColor: '#000000', duration },
  });

  it('gives a list and an object field a stand-in of their shape', () => {
    expect(probeValue({ name: 'v', ...fields.viewports } as never)).toEqual([{}]);
    expect(
      probeValue({
        name: 'v',
        type: 'list',
        items: { type: 'object', properties: { trim: { type: 'time', min: 2 } } },
      } as never)
    ).toEqual([{ trim: 2 }]);
    expect(probeValue({ name: 'i', ...fields.intro } as never)).toEqual({ hold: 1 });
  });

  it('accepts a numeric slot filled from a list item or an object property', () => {
    const template = {
      global: {
        fields: {
          intro: {
            type: 'object',
            required: true,
            properties: { hold: { type: 'number', min: 1, max: 9, required: true } },
          },
          viewports: {
            type: 'list',
            required: true,
            items: { type: 'object', properties: { trim: { type: 'time', required: true } } },
          },
        },
      },
      sections: [bg('a', '{{ intro.hold }}'), bg('b', '{{ viewports.0.trim }}')],
    };
    const result = new TemplateValidator().validateTemplate(template);

    expect(result.errors ?? []).toEqual([]);
    expect(result.success).toBe(true);
  });
});

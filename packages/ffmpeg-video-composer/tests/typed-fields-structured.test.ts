import { describe, it, expect } from 'vitest';
import { coerceFieldValue, resolveFields, valueAtPath, type FieldValue } from '@/core/fields';
import { GlobalConfigSchema } from '@/schemas/template.schemas';

const fields = {
  intro: { type: 'object', properties: { headline: { type: 'text', maxLength: 40 } } },
  viewports: {
    type: 'list',
    maxItems: 4,
    items: {
      type: 'object',
      properties: { name: { type: 'text' }, trim: { type: 'time' }, capture: { type: 'media' } },
    },
  },
};

function template(extra: Record<string, unknown> = {}) {
  return {
    global: { fields },
    sections: [{ name: 's', options: { duration: '{{ viewports.0.trim }}' }, title: '{{ intro.headline }}', ...extra }],
  };
}

const goodValues = {
  intro: { headline: 'Filter alerts' },
  viewports: [{ name: 'desktop', trim: '0:02', capture: 'a.webm' }],
};

describe('list and object fields', () => {
  it('accepts the declarations in the schema', () => {
    expect(GlobalConfigSchema.safeParse({ fields }).success).toBe(true);
    expect(GlobalConfigSchema.safeParse({ fields: { a: { type: 'list', maxItems: 65 } } }).success).toBe(false);
  });

  it('fills a dotted path with the typed value', () => {
    const out = resolveFields(template(), goodValues);

    expect(out.descriptor.sections[0]).toMatchObject({ options: { duration: 2 }, title: 'Filter alerts' });
    expect(out.issues).toEqual([]);
  });

  it('keeps the coerced structured values for later passes', () => {
    const out = resolveFields(template(), goodValues);

    expect(out.values.viewports).toEqual([{ name: 'desktop', trim: 2, capture: 'a.webm' }]);
    expect(valueAtPath(out.values, 'viewports.0.name')).toBe('desktop');
    expect(valueAtPath(out.values, 'viewports.1.name')).toBeUndefined();
    expect(valueAtPath(out.values, 'intro.nope')).toBeUndefined();
    expect(valueAtPath(out.values, 'intro.constructor')).toBeUndefined();
  });

  it('takes a whole-string placeholder to the list itself', () => {
    const out = resolveFields(template({ over: '{{ viewports }}' }), goodValues);

    expect(out.descriptor.sections[0]).toMatchObject({ over: [{ name: 'desktop', trim: 2, capture: 'a.webm' }] });
  });

  it('reports an ill-typed item with its path', () => {
    const out = resolveFields(template(), { ...goodValues, viewports: [{ name: 'd', trim: 'soon', capture: 'a' }] });

    expect(out.issues).toHaveLength(1);
    expect(out.issues[0]).toMatchObject({ field: 'viewports', code: 'field_type_mismatch', path: 'viewports[0].trim' });
  });

  it('refuses more items than maxItems', () => {
    const item = { name: 'd', trim: 1, capture: 'a' };
    const out = resolveFields(template(), { ...goodValues, viewports: [item, item, item, item, item] });

    expect(out.issues.map((issue) => issue.code)).toEqual(['field_list_too_long']);
  });

  it('refuses a list used whole inside text', () => {
    const out = resolveFields(template({ note: 'x {{ viewports }}' }), goodValues);

    expect(out.issues.map((issue) => issue.code)).toEqual(['field_structured_in_text']);
    expect(out.descriptor.sections[0]).toMatchObject({ note: 'x {{ viewports }}' });
  });

  it('suggests the nearest key for an unknown object key', () => {
    const out = resolveFields(template(), { ...goodValues, intro: { headlin: 'x' } });

    expect(out.issues[0]).toMatchObject({ code: 'field_unknown_key', path: 'intro.headlin', suggestion: 'headline' });
  });

  it('uses a default list and rejects a value that is not a list', () => {
    const withDefault = {
      global: { fields: { tags: { type: 'list', items: { type: 'text' }, default: ['a', 'b'] } } },
    };

    expect(resolveFields(withDefault, {}).values.tags).toEqual(['a', 'b']);
    expect(resolveFields(withDefault, { tags: 'a' }).issues[0]).toMatchObject({ code: 'field_type_mismatch' });
  });

  it('exposes coercion as a pure function', () => {
    const field = { name: 'viewports', ...fields.viewports } as Parameters<typeof coerceFieldValue>[0];
    const coerced = coerceFieldValue(field, goodValues.viewports);

    expect(coerced).toEqual({
      ok: true,
      value: [{ name: 'desktop', trim: 2, capture: 'a.webm' }] satisfies FieldValue,
    });
  });

  it('leaves a template without structured fields untouched', () => {
    const plain = {
      global: { fields: { TITLE: { type: 'text', default: 'Hello' } } },
      sections: [{ name: 's', title: '{{ TITLE }} {{ other.key }}' }],
    };
    const out = resolveFields(plain, {});

    expect(out.descriptor).toEqual({ global: {}, sections: [{ name: 's', title: 'Hello {{ other.key }}' }] });
    expect(out.issues).toEqual([]);
  });
});

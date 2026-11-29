import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { TemplateValidator } from '@/services/TemplateValidator';
import { fieldAdvisories } from '@/services/field-advisories';
import { expandSectionsSafe } from '@/core/expand-sections';
import { coerceStructured, valueAtPath } from '@/core/fields';
import { fillScope } from '@/core/fields/scopes';

// A field declaration is checked against the field schema before any value is coerced through it: a list
// with no `items` or an object whose properties are not specs is a finding, never a TypeError, and the
// maxItems ceiling holds even where validation never ran.

function template(fields: unknown, sections: unknown[] = []): Record<string, unknown> {
  return {
    global: { orientation: 'landscape', musicEnabled: false, fields },
    sections: [
      { type: 'color_background', name: 'card', options: { duration: 1, backgroundColor: '#204060' } },
      ...sections,
    ],
  };
}

const repeated = {
  type: 'color_background',
  name: 'item',
  repeat: { over: 'items' },
  options: { duration: 1, backgroundColor: '#204060' },
};

describe('field declarations', () => {
  it('reports a list field without items at its declaration, before coercing a value', () => {
    const result = new TemplateValidator().validateForRender(template({ items: { type: 'list' } }, [repeated]), {
      fields: { items: ['a', 'b'] },
    });

    expect(result.success).toBe(false);
    expect(result.errors?.map((error) => error.path)).toContain('global.fields.items.items');
  });

  it('reports a maxItems above the ceiling before a repeat expands', () => {
    const fields = { items: { type: 'list', items: { type: 'text' }, maxItems: 1_000_000 } };
    const values = { items: Array.from({ length: 200 }, (_, index) => `item ${index}`) };
    const result = new TemplateValidator().validateForRender(template(fields, [repeated]), { fields: values });

    expect(result.success).toBe(false);
    expect(result.errors?.map((error) => error.path)).toContain('global.fields.items.maxItems');
  });

  it('gives a structured failure, not a TypeError, where no validation ran', () => {
    expect(coerceStructured({ name: 'items', type: 'list' }, ['a'])).toMatchObject({ ok: false, path: 'items' });
    expect(
      coerceStructured({ name: 'card', type: 'object', properties: { title: 'text' as never } }, { title: 'x' })
    ).toMatchObject({ ok: false });
    expect(() => fieldAdvisories(template({ items: { type: 'list' } }), { items: ['a'] })).not.toThrow();
    expect(() => expandSectionsSafe(template({ items: { type: 'list' } }, [repeated]), { items: ['a'] })).not.toThrow();
  });

  it('caps a list at the maxItems ceiling even when the declaration never went through the schema', () => {
    const many = Array.from({ length: 200 }, (_, index) => `item ${index}`);
    const coerced = coerceStructured(
      { name: 'items', type: 'list', items: { type: 'text' }, maxItems: 1_000_000 },
      many
    );

    expect(coerced).toMatchObject({ ok: false, code: 'field_list_too_long' });
  });
});

describe('a null inside the project', () => {
  it('reads past it as no value instead of throwing', () => {
    expect(valueAtPath({ links: null as never }, 'links.docs')).toBeUndefined();
    expect(() => fillScope({ text: '{{ project.links.docs }}' }, 'project', { links: null })).not.toThrow();
  });
});

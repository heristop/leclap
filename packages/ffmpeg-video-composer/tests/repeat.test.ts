import { describe, it, expect } from 'vitest';
import type { TemplateDescriptor } from '@/schemas/template.schemas';
import { fillScope } from '@/core/fields/scopes';
import { expandRepeats } from '@/core/repeat';
import { expandSectionsSafe } from '@/core/expand-sections';
import { RepeatSchema } from '@/schemas/repeat.schemas';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';

const viewports = [
  { name: 'desktop', seconds: 4 },
  { name: 'mobile', seconds: 4.8 },
];

const listField = {
  viewports: {
    type: 'list',
    items: { type: 'object', properties: { name: { type: 'text' }, seconds: { type: 'number' } } },
  },
};

function template(section: Record<string, unknown>, fields: Record<string, unknown> = listField): TemplateDescriptor {
  return {
    global: { fields },
    sections: [
      { name: 'intro', type: 'color_background' },
      { type: 'color_background', ...section },
    ],
  } as unknown as TemplateDescriptor;
}

type Out = Array<{ name: string; options?: Record<string, unknown>; repeat?: unknown; prefix?: string }>;

const sectionsOf = (descriptor: TemplateDescriptor) => descriptor.sections as unknown as Out;

describe('fillScope', () => {
  it('takes the typed value for a whole-string placeholder and text inside a longer one', () => {
    const node = { a: '{{ item.seconds }}', b: 'at {{ item.name }} #{{ item.index }}', c: ['{{ item.index }}'] };

    expect(fillScope(node, 'item', { name: 'desktop', seconds: 4 }, 1)).toEqual({
      a: 4,
      b: 'at desktop #1',
      c: [1],
    });
  });

  it('leaves other scopes, unknown paths and structured values in text untouched', () => {
    const node = { a: '{{ other.x }}', b: '{{ item.nope }}', c: 'x {{ item.tags }}' };

    expect(fillScope(node, 'item', { tags: ['a'] }, 0)).toEqual(node);
  });
});

describe('expandRepeats', () => {
  it('expands one section per item, in order', () => {
    const out = expandRepeats(
      template({ name: 'compare', repeat: { over: 'viewports' }, options: { duration: '{{ item.seconds }}' } }),
      { viewports }
    );

    expect(out.errors).toEqual([]);
    expect(sectionsOf(out.descriptor).map((s) => [s.name, s.options?.duration])).toEqual([
      ['intro', undefined],
      ['compare_0', 4],
      ['compare_1', 4.8],
    ]);
    expect(sectionsOf(out.descriptor)[1]).not.toHaveProperty('repeat');
  });

  it('uses an item placeholder in the name instead of the index suffix', () => {
    const out = expandRepeats(template({ name: 'cmp_{{ item.name }}', repeat: { over: 'viewports' } }), { viewports });

    expect(sectionsOf(out.descriptor).map((s) => s.name)).toEqual(['intro', 'cmp_desktop', 'cmp_mobile']);
  });

  it('honours a custom alias', () => {
    const out = expandRepeats(
      template({ name: 'c', repeat: { over: 'viewports', as: 'pair' }, options: { title: '{{ pair.name }}' } }),
      { viewports }
    );

    expect(sectionsOf(out.descriptor).map((s) => s.options?.title)).toEqual([undefined, 'desktop', 'mobile']);
  });

  it('fills item placeholders in a repeated partial ref before it expands', () => {
    const out = expandRepeats(
      template({
        type: 'partial',
        ref: 'evidence-comparison',
        repeat: { over: 'viewports' },
        variables: { label: '{{ item.name }}' },
      }),
      { viewports }
    );
    const refs = sectionsOf(out.descriptor).slice(1);

    expect(refs.map((s) => s.prefix)).toEqual(['evidence-comparison_0', 'evidence-comparison_1']);
    expect(refs.map((s) => (s as { variables?: unknown }).variables)).toEqual([
      { label: 'desktop' },
      { label: 'mobile' },
    ]);
  });

  it('reports repeat_empty for an empty list', () => {
    const out = expandRepeats(template({ name: 'c', repeat: { over: 'viewports' } }), { viewports: [] });

    expect(out.errors[0]).toMatchObject({ code: 'repeat_empty', path: 'sections[1].repeat.over' });
  });

  it('validating without content, repeats an empty default once as a stand-in, as it does a list with no value', () => {
    const gated = template({ $when: 'viewports.0', name: 'c', repeat: { over: 'viewports' } });
    const out = expandRepeats(gated, { viewports: [] }, { lenient: true });

    expect(out.errors).toEqual([]);
    expect(sectionsOf(out.descriptor).map((section) => section.name)).toEqual(['intro', 'c_0']);
  });

  it('reports repeat_empty for an optional list with no value', () => {
    const out = expandRepeats(template({ name: 'c', repeat: { over: 'viewports' } }), {});

    expect(out.errors[0]).toMatchObject({ code: 'repeat_empty', path: 'sections[1].repeat.over' });
  });

  it('reports repeat_unknown_list with a suggestion', () => {
    const out = expandRepeats(template({ name: 'c', repeat: { over: 'viewport' } }), { viewports });

    expect(out.errors[0]).toMatchObject({ code: 'repeat_unknown_list', suggestion: 'viewports' });
  });

  it('reports repeat_duplicate_name when two copies share a name', () => {
    const out = expandRepeats(template({ name: 'c_{{ item.name }}', repeat: { over: 'viewports' } }), {
      viewports: [{ name: 'a' }, { name: 'a' }],
    });

    expect(out.errors[0]).toMatchObject({ code: 'repeat_duplicate_name', path: 'sections[1].repeat' });
  });

  it('is a no-op without repeat', () => {
    const descriptor = template({ name: 'plain' });
    const out = expandRepeats(descriptor, { viewports });

    expect(out.errors).toEqual([]);
    expect(out.descriptor).toEqual(descriptor);
  });
});

describe('expandSectionsSafe', () => {
  const repeated = template({
    name: 'compare',
    repeat: { over: 'viewports' },
    options: { duration: '{{ item.seconds }}' },
  });

  it('repeats from the raw field values, coercing them first', () => {
    const out = expandSectionsSafe(repeated, { viewports: [{ name: 'd', seconds: '3' }] });

    expect(out.ok && sectionsOf(out.data as TemplateDescriptor).map((s) => s.options?.duration)).toEqual([
      undefined,
      3,
    ]);
  });

  it('uses the declared default when no value is given', () => {
    const withDefault = template(
      { name: 'compare', repeat: { over: 'viewports' } },
      { viewports: { ...listField.viewports, default: [{ name: 'a', seconds: 1 }] } }
    );
    const out = expandSectionsSafe(withDefault, {});

    expect(out.ok && sectionsOf(out.data as TemplateDescriptor).map((s) => s.name)).toEqual(['intro', 'compare_0']);
  });

  it('fails with repeat_empty, not field_missing_required, for an absent optional list', () => {
    const out = expandSectionsSafe(repeated, {});

    expect(out).toMatchObject({ ok: false, error: { code: 'repeat_empty' } });
  });

  it('expands one stand-in copy when no values are given (authoring validation)', () => {
    const out = expandSectionsSafe(repeated);

    expect(out.ok && sectionsOf(out.data as TemplateDescriptor).map((s) => [s.name, s.repeat])).toEqual([
      ['intro', undefined],
      ['compare_0', undefined],
    ]);
    expect(out.ok && sectionsOf(out.data as TemplateDescriptor)[1].options?.duration).toBe(1);
  });

  it('expands partial refs after repeating them', () => {
    const partials = [{ id: 'p', sections: [{ name: 'one', type: 'color_background' }] }];
    const out = expandSectionsSafe(
      { ...template({ type: 'partial', ref: 'p', repeat: { over: 'viewports' } }), partials },
      { viewports }
    );

    expect(out.ok && sectionsOf(out.data as TemplateDescriptor).map((s) => s.name)).toEqual([
      'intro',
      'p_0one',
      'p_1one',
    ]);
  });
});

describe('repeat in the template schema', () => {
  it('parses over and alias strictly', () => {
    expect(RepeatSchema.safeParse({ over: 'viewports', as: 'pair' }).success).toBe(true);
    expect(RepeatSchema.safeParse({ over: 'view ports' }).success).toBe(false);
    expect(RepeatSchema.safeParse({ over: 'a', extra: 1 }).success).toBe(false);
  });

  it('validates a repeated template and reports an empty list through the validator', () => {
    const repeated = template({ name: 'compare', repeat: { over: 'viewports' } });
    const validator = new BaseTemplateValidator();

    expect(validator.validateTemplate(repeated, { fields: { viewports } }).success).toBe(true);
    expect(validator.validateTemplate(repeated, { fields: { viewports: [] } }).errors?.[0]).toMatchObject({
      code: 'repeat_empty',
    });
  });

  it('validates a repeated template with no values: no throw, no error for the item placeholders', () => {
    const repeated = template({
      name: 'compare',
      repeat: { over: 'viewports' },
      options: { duration: '{{ item.seconds }}' },
      caption: { text: { en: '{{ item.name }}' } },
    });
    const result = new BaseTemplateValidator().validateTemplate(repeated);

    expect(result.errors ?? []).toEqual([]);
    expect(result.success).toBe(true);
  });
});

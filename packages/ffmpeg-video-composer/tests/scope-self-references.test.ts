import { describe, it, expect } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';

// A scope default may name a path of a merged scope, its own included. One that reads itself back, directly or
// through another default or another scope, has no value to write: it is refused as a loop, never a stack overflow.

type Bag = Record<string, unknown>;

const section = (text: string): Bag => ({ name: 's', type: 'color_background', options: { duration: 1 }, text });
const scoped = (scopes: Bag, text: string): Bag => ({ global: { scopes }, sections: [section(text)] });

const LOOPS: Record<string, Bag> = {
  'a default that names itself': scoped({ evidence: { defaults: { x: '{{ evidence.x }}' } } }, '{{ evidence.x }}'),
  'two defaults that name each other': scoped(
    { evidence: { defaults: { x: '{{ evidence.y }}', y: '{{ evidence.x }}' } } },
    '{{ evidence.x }}'
  ),
  'two scopes that name each other': scoped(
    { a: { defaults: { x: '{{ b.y }}' } }, b: { defaults: { y: '{{ a.x }}' } } },
    '{{ a.x }}'
  ),
  'a default that names its own scope whole': scoped({ s: { defaults: { x: '{{ s }}' } } }, '{{ s.x }}'),
};

describe('a scope default that reads itself back', () => {
  for (const [what, template] of Object.entries(LOOPS)) {
    it(`${what}: refused as scope_reference_loop`, () => {
      const result = expandSectionsSafe(template, {});

      expect(result.ok).toBe(false);
      expect(result.ok ? undefined : result.error.code).toBe('scope_reference_loop');
    });

    it(`${what}: validation reports it instead of throwing`, () => {
      const result = new BaseTemplateValidator().validateTemplate(template);

      expect(result.success).toBe(false);
      expect(result.errors?.map((error) => error.code)).toContain('scope_reference_loop');
    });
  }

  it('a chain that ends in a value is written', () => {
    const result = expandSectionsSafe(
      scoped({ a: { defaults: { x: '{{ b.y }}' } }, b: { defaults: { y: 'hello' } } }, '{{ a.x }}'),
      {}
    );

    expect(result.ok && ((result.data as Bag).sections as Bag[])[0].text).toBe('hello');
  });
});

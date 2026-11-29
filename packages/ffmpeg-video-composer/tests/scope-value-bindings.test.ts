import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import '@/schemas/project-file.schemas';
import { TemplateValidator } from '@/services/TemplateValidator';

// The values of a render bind the template's variables and form fields as well as the keys of a typed scope: a
// value named after a template variable or a form field is not checked against the scope's block schema.

type Bag = Record<string, unknown>;

const greeting: Bag = {
  type: 'color_background',
  name: 'a',
  options: { backgroundColor: '#000000', duration: 1 },
  filters: [{ type: 'drawtext', values: { text: { en: 'Hi {{ who }}' }, fontsize: 40, fontcolor: 'white' } }],
};
const scope = { evidence: { project: 'evidence', defaults: {} } };

function codes(template: Bag, fields: Bag): string[] {
  const result = new TemplateValidator().validateForRender(template, { fields });

  return (result.errors ?? []).map((error) => error.code);
}

describe('a render value next to a typed scope', () => {
  it('binds a template variable without a scope_unknown_key', () => {
    const template = { global: { variables: { who: 'Bob' }, scopes: scope }, sections: [greeting] };

    expect(codes(template, { who: 'Alice' })).toEqual([]);
  });

  it('binds a form field without a scope_unknown_key', () => {
    const form = { type: 'form', name: 'f', options: { duration: 1, fields: [{ name: 'email', type: 'text' }] } };
    const template = { global: { scopes: scope }, sections: [greeting, form] };

    expect(codes(template, { email: 'a@b.c' })).not.toContain('scope_unknown_key');
  });

  it('still checks a variable named after a key of the block, which the scope takes too', () => {
    const template = { global: { variables: { layout: 'x' }, scopes: scope }, sections: [greeting] };

    expect(codes(template, { layout: { top: 'tall' } })).toContain('scope_invalid_value');
  });

  it('still refuses a key that is neither a binding nor a key of the block', () => {
    const template = { global: { variables: { who: 'Bob' }, scopes: scope }, sections: [greeting] };

    expect(codes(template, { layuot: {} })).toContain('scope_unknown_key');
  });
});

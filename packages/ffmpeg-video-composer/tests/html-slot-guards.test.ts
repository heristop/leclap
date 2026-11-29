import { describe, it, expect } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveFields } from '@/core/fields';
import { htmlSlots } from '@/core/html/html-slots';

// The sink of a content placeholder in the markup of an html layer is read as the parser reads the markup
// (core/html/html-parse.ts): a comment holding a quote, a bare `<` in text or `<div/style=…>` before it must not
// turn a style attribute or an unquoted attribute into a quoted one, whatever fills it.

type Bag = Record<string, unknown>;
type Outcome = { refused: string } | { html: string };

const layer = (html: string): Bag => ({ name: 'h', type: 'html', html, width: 200, height: 40 });
const section = (html: string): Bag => ({
  name: 'a',
  type: 'color_background',
  options: { duration: 1, backgroundColor: '#000000' },
  inputs: [layer(html)],
});

function expanded(template: Bag, values: Bag): Outcome {
  const result = expandSectionsSafe(template, values);

  if (!result.ok) return { refused: result.error.code };

  const sections = (result.data as { sections: Bag[] }).sections;

  return { html: ((sections[0].inputs as Bag[])[0] as Bag).html as string };
}

// Each content source writes `value` where `{{ x }}` stands in `html`.
const SOURCES: Record<string, (html: (placeholder: string) => string, value: string) => Outcome> = {
  scope: (html, value) =>
    expanded(
      { global: { scopes: { s: { defaults: { c: 'red' } } } }, sections: [section(html('{{ s.c }}'))] },
      { c: value }
    ),
  field: (html, value) => {
    const descriptor = { global: { fields: { c: { type: 'text' } } }, sections: [section(html('{{ c }}'))] };
    const resolved = resolveFields(descriptor, { c: value });
    const issue = resolved.issues.at(0);

    if (issue) return { refused: issue.code };

    return { html: ((resolved.descriptor.sections[0].inputs as Bag[])[0] as Bag).html as string };
  },
  repeat: (html, value) =>
    expanded(
      {
        global: { fields: { rows: { type: 'list', items: { type: 'object', properties: { c: { type: 'text' } } } } } },
        sections: [{ ...section(html('{{ item.c }}')), repeat: { over: 'rows' } }],
      },
      { rows: [{ c: value }] }
    ),
  'escaping partial': (html, value) =>
    expanded(
      {
        partials: [{ id: 'p', escape: true, variables: { c: 'red' }, sections: [section(html('{{ c }}'))] }],
        sections: [{ type: 'partial', ref: 'p', variables: { c: value } }],
      },
      {}
    ),
};

const REFUSALS: Record<string, string> = {
  scope: 'scope_unsafe_value',
  field: 'field_type_mismatch',
  repeat: 'scope_unsafe_value',
  'escaping partial': 'partial_variable_unsafe',
};

// What comes before the tag holding the placeholder.
const PREFIXES: Record<string, string> = {
  'an HTML comment holding a quote': "<!-- it's the label --><p>x</p>",
  'a bare < in text': "<p>a < b, isn't it</p>",
  'nothing (control)': '',
};

const CSS = 'red; display: none';
const ATTRIBUTE = 'a style=display:none';
const QUOTE = 'a" style="display:none';

describe('a content value in a style attribute after markup the old tokenizer misread', () => {
  for (const [source, fill] of Object.entries(SOURCES)) {
    for (const [what, prefix] of Object.entries(PREFIXES)) {
      it(`${source}: refused after ${what}`, () => {
        const outcome = fill((ph) => `${prefix}<div style="color: ${ph}">x</div>`, CSS);

        expect(outcome).toEqual({ refused: REFUSALS[source] });
      });
    }

    it(`${source}: refused in <div/style="…"> (a slash before the attribute)`, () => {
      expect(fill((ph) => `<div/style="color: ${ph}">x</div>`, CSS)).toEqual({ refused: REFUSALS[source] });
    });
  }
});

describe('a content value in an unquoted attribute after markup the old tokenizer misread', () => {
  for (const [source, fill] of Object.entries(SOURCES)) {
    for (const [what, prefix] of Object.entries(PREFIXES)) {
      it(`${source}: refused after ${what}`, () => {
        expect(fill((ph) => `${prefix}<div data-x=${ph}>x</div>`, ATTRIBUTE)).toEqual({ refused: REFUSALS[source] });
      });
    }

    it(`${source}: refused in <div/style=…> unquoted`, () => {
      expect(fill((ph) => `<div/style=color:${ph}>x</div>`, 'red;display:none')).toEqual({
        refused: REFUSALS[source],
      });
    });
  }
});

describe('a content value in a quoted attribute after the same markup', () => {
  for (const [source, fill] of Object.entries(SOURCES)) {
    for (const [what, prefix] of Object.entries({ ...PREFIXES, 'a slash before the attribute': '' })) {
      const tag = what === 'a slash before the attribute' ? '<div/title=' : '<div title=';

      it(`${source}: escaped, not refused, after ${what}`, () => {
        const outcome = fill((ph) => `${prefix}${tag}"${ph}">x</div>`, QUOTE);

        expect(outcome).toEqual({ html: `${prefix}${tag}"a&quot; style=&quot;display:none">x</div>` });
      });
    }
  }
});

describe('a content value where the markup would read it as a tag', () => {
  const PLACES: Record<string, (ph: string) => string> = {
    'right after a bare <': (ph) => `<p>x</p><${ph}`,
    'right after a bare </': (ph) => `<p>x</${ph}`,
    'as an attribute name': (ph) => `<div ${ph}="red">x</div>`,
    'inside a comment': (ph) => `<!-- ${ph} --><p>x</p>`,
  };

  for (const [source, fill] of Object.entries(SOURCES)) {
    for (const [where, html] of Object.entries(PLACES)) {
      it(`${source}: refused ${where}`, () => {
        expect(fill(html, 'div')).toEqual({ refused: REFUSALS[source] });
      });
    }
  }
});

describe('htmlSlots', () => {
  const slotOf = (html: string) => htmlSlots(html)(html.indexOf('{{'));

  it('reads the markup as the parser does', () => {
    expect(slotOf('<p>{{ x }}</p>')).toBe('content');
    expect(slotOf('<div title="a" style = \'color: {{ x }}\'>x</div>')).toBe('style');
    expect(slotOf('<div STYLE="color: {{ x }}">x</div>')).toBe('style');
    expect(slotOf('<style>.a::before{content:"<"} .b { color: {{ x }} }</style>')).toBe('stylesheet');
    expect(slotOf('<style>.a{}</style><div title="{{ x }}">x</div>')).toBe('quoted');
    expect(slotOf('<p>a < b {{ x }}</p>')).toBe('content');
    expect(slotOf('<div title="{{ x }}>x</div>')).toBe('tag');
  });
});

describe('a content value that an empty value before it moves right after a bare <', () => {
  const ATTACK = 'div style=background:red;display:none';
  const expandedHtml = (template: Bag, values: Bag): Outcome => expanded(template, values);
  const ADJACENT: Record<string, (html: (a: string, c: string) => string) => Outcome> = {
    scope: (html) =>
      expandedHtml(
        {
          global: { scopes: { s: { defaults: { a: '', c: 'x' } } } },
          sections: [section(html('{{ s.a }}', '{{ s.c }}'))],
        },
        { c: ATTACK }
      ),
    field: (html) => {
      const descriptor = {
        global: { fields: { a: { type: 'text' }, c: { type: 'text' } } },
        sections: [section(html('{{ a }}', '{{ c }}'))],
      };
      const resolved = resolveFields(descriptor, { a: '', c: ATTACK });
      const issue = resolved.issues.at(0);

      if (issue) return { refused: issue.code };

      return { html: ((resolved.descriptor.sections[0].inputs as Bag[])[0] as Bag).html as string };
    },
    repeat: (html) =>
      expandedHtml(
        {
          global: {
            fields: {
              rows: {
                type: 'list',
                items: { type: 'object', properties: { a: { type: 'text' }, c: { type: 'text' } } },
              },
            },
          },
          sections: [{ ...section(html('{{ item.a }}', '{{ item.c }}')), repeat: { over: 'rows' } }],
        },
        { rows: [{ a: '', c: ATTACK }] }
      ),
    'escaping partial': (html) =>
      expandedHtml(
        {
          partials: [
            { id: 'p', escape: true, variables: { a: '', c: 'red' }, sections: [section(html('{{ a }}', '{{ c }}'))] },
          ],
          sections: [{ type: 'partial', ref: 'p', variables: { a: '', c: ATTACK } }],
        },
        {}
      ),
  };

  for (const [source, fill] of Object.entries(ADJACENT)) {
    it(`${source}: refused when it would open a tag`, () => {
      expect(fill((a, c) => `<p>q</p><${a}${c}`)).toEqual({ refused: REFUSALS[source] });
    });

    it(`${source}: refused when it would close a tag`, () => {
      expect(fill((a, c) => `<p>q</p><${a}/${c}`)).toEqual({ refused: REFUSALS[source] });
    });

    it(`${source}: written as text when nothing before it opens a tag`, () => {
      expect(fill((_a, c) => `<p>${c}</p>`)).toEqual({ html: `<p>${ATTACK.replace(/'/g, '&#39;')}</p>` });
    });
  }
});

describe('a content value that template text written before it puts inside a tag', () => {
  const ATTACK = 'div style=background:red;display:none';

  it('is refused once the markup is assembled (a partial default that writes a bare <)', () => {
    const rows = { type: 'list', items: { type: 'object', properties: { c: { type: 'text' } } } };
    const outcome = expanded(
      {
        global: { fields: { rows } },
        partials: [{ id: 'p', variables: { lt: '<', c: 'x' }, sections: [section('<p>q</p>{{ lt }}{{ c }}')] }],
        sections: [{ type: 'partial', ref: 'p', repeat: { over: 'rows' }, variables: { c: '{{ item.c }}' } }],
      },
      { rows: [{ c: ATTACK }] }
    );

    expect(outcome).toEqual({ refused: 'partial_variable_unsafe' });
  });

  it('is refused in a scope fill when a template default writes the <', () => {
    const outcome = expanded(
      { global: { scopes: { s: { defaults: { lt: '<', c: 'x' } } } }, sections: [section('{{ s.lt }}{{ s.c }}')] },
      { c: ATTACK }
    );

    expect(outcome).not.toEqual(expect.objectContaining({ html: expect.stringContaining('<div') }));
  });
});

describe('the refusal when the template text before a content value moves it', () => {
  function refusal(template: Bag, values: Bag): { code: string; message: string; hint?: string } {
    const result = expandSectionsSafe(template, values);

    if (result.ok) throw new Error('expected a refusal');

    return result.error;
  }

  const rows = { type: 'list', items: { type: 'object', properties: { c: { type: 'text' } } } };

  it('blames the partial default that writes the markup, not the content (partial fill)', () => {
    const error = refusal(
      {
        global: { fields: { rows } },
        partials: [{ id: 'p', variables: { open: '<div title="', c: 'x' }, sections: [section('{{ open }}{{ c }}')] }],
        sections: [{ type: 'partial', ref: 'p', repeat: { over: 'rows' }, variables: { c: '{{ item.c }}' } }],
      },
      { rows: [{ c: 'hello' }] }
    );

    expect(error.code).toBe('partial_variable_unsafe');
    expect(error.message).toContain('{{ open }}');
    expect(error.message).toMatch(/moves it into a tag or an attribute/);
    expect(error.message).not.toMatch(/it contains markup/);
    expect(error.hint).toMatch(/template/);
    expect(error.hint).not.toMatch(/give plain text/);
  });

  const rowsOf = (...names: string[]) => ({
    type: 'list',
    items: { type: 'object', properties: Object.fromEntries(names.map((name) => [name, { type: 'text' }])) },
  });

  it('blames the default that writes the < or the quote, not a later default that writes text', () => {
    const error = refusal(
      {
        global: { fields: { rows } },
        partials: [
          {
            id: 'p',
            variables: { open: '<div title="', label: 'Hi', c: 'x' },
            sections: [section('{{ open }}{{ label }}{{ c }}')],
          },
        ],
        sections: [{ type: 'partial', ref: 'p', repeat: { over: 'rows' }, variables: { c: '{{ item.c }}' } }],
      },
      { rows: [{ c: 'hello' }] }
    );

    expect(error.message).toContain('{{ open }}');
    expect(error.message).not.toContain('{{ label }}');
  });

  it('keeps the content message when an empty content value lets a bare < move the next one', () => {
    const error = refusal(
      {
        global: { fields: { rows: rowsOf('e', 'c') } },
        partials: [
          { id: 'p', variables: { brand: 'Acme', e: '', c: 'x' }, sections: [section('{{ brand }}<{{ e }}{{ c }}')] },
        ],
        sections: [
          { type: 'partial', ref: 'p', repeat: { over: 'rows' }, variables: { e: '{{ item.e }}', c: '{{ item.c }}' } },
        ],
      },
      { rows: [{ e: '', c: 'b' }] }
    );

    expect(error.code).toBe('partial_variable_unsafe');
    expect(error.message).not.toContain('{{ brand }}');
  });

  it('names the content variable that was moved, not the first one of the text', () => {
    const error = refusal(
      {
        global: { fields: { rows: rowsOf('a', 'c') } },
        partials: [
          {
            id: 'p',
            variables: { a: 'x', open: '<div title="', c: 'x' },
            sections: [section('<p>{{ a }}</p>{{ open }}{{ c }}')],
          },
        ],
        sections: [
          { type: 'partial', ref: 'p', repeat: { over: 'rows' }, variables: { a: '{{ item.a }}', c: '{{ item.c }}' } },
        ],
      },
      { rows: [{ a: 'first', c: 'hello' }] }
    );

    expect(error.message).toContain('{{ open }}');
    expect(error.message).toMatch(/Partial variable "c"/);
  });
});

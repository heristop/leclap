import { describe, it, expect } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { applyVariables } from '@/core/partial-variables';

// A repeat item is content (a list field of the content file), never template text: every sink its
// `{{ item.* }}` placeholders reach gets the guards of a scope value, directly or through partial refs.

type Bag = Record<string, unknown>;

const HOSTILE = ['24,drawbox=c=red', 'a;b', '[x]', "'", '\\', ':'];
const MARKUP = '<img src=x onerror=1>';
const ESCAPED = '&lt;img src=x onerror=1&gt;';

const rows = {
  type: 'list',
  items: {
    type: 'object',
    properties: { size: { type: 'text' }, label: { type: 'text' }, ink: { type: 'text' } },
  },
};
const fields = { rows, other: { type: 'text', default: 'secret' } };

// Item 0 is clean, item 1 carries the value under test: the refusal names `rows[1].<key>`.
const values = (item: Bag): Bag => ({ rows: [{ size: '3', label: 'ok', ink: 'red' }, item] });

const layer = (html: string, css?: string): Bag => ({
  name: 'copy',
  type: 'html',
  width: 10,
  height: 10,
  html,
  ...(css !== undefined && { css }),
});

// The sinks a value can reach in a section: a raw filter value, drawn text, markup and styles.
const sinks = (read: (key: string) => string): Bag => ({
  type: 'color_background',
  options: { duration: 1, backgroundColor: '#000000' },
  filters: [{ type: 'drawtext', values: { fontsize: read('size'), text: read('label') } }],
  inputs: [layer(`<p>${read('label')}</p>`, `.a { color: ${read('ink')} }`)],
});

const item = (key: string) => `{{ item.${key} }}`;
const variable = (key: string) => `{{ ${key} }}`;

function partial(id: string, escape: boolean, section: Bag = { name: 'one', ...sinks(variable) }): Bag {
  return { id, ...(escape && { escape: true }), variables: { size: 1, label: 'x', ink: 'blue' }, sections: [section] };
}

const refVariables = { size: item('size'), label: item('label'), ink: item('ink') };

function descriptor(sections: Bag[], partials: Bag[] = []): Bag {
  return { global: { orientation: 'landscape', fields }, partials, sections };
}

// The sinks written in the repeated section itself.
const authored = descriptor([{ name: 'row', repeat: { over: 'rows' }, ...sinks(item) }]);

// The item handed to a partial ref, escaping or not.
const viaRef = (escape: boolean): Bag =>
  descriptor(
    [{ type: 'partial', ref: 'p', repeat: { over: 'rows' }, variables: refVariables }],
    [partial('p', escape)]
  );

// The item handed to a partial that hands it on to a nested one.
const nested = (outerEscapes: boolean, innerEscapes: boolean): Bag =>
  descriptor(
    [{ type: 'partial', ref: 'outer', repeat: { over: 'rows' }, variables: refVariables }],
    [
      partial('outer', outerEscapes, {
        type: 'partial',
        ref: 'p',
        variables: { size: variable('size'), label: variable('label'), ink: variable('ink') },
      }),
      partial('p', innerEscapes),
    ]
  );

const ROUTES: Array<[string, Bag]> = [
  ['the repeated section', authored],
  ['a partial that does not escape', viaRef(false)],
  ['a partial that escapes', viaRef(true)],
  ['a non-escaping partial nesting a non-escaping one', nested(false, false)],
  ['an escaping partial nesting a non-escaping one', nested(true, false)],
  ['a non-escaping partial nesting an escaping one', nested(false, true)],
];

function expanded(template: Bag, given: Bag): Bag {
  const result = expandSectionsSafe(template, given);

  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return result.data as Bag;
}

function refusal(template: Bag, given: Bag) {
  const result = expandSectionsSafe(template, given);

  if (result.ok) throw new Error('expected the expansion to be refused');

  return result.error;
}

const second = (out: Bag): Bag => (out.sections as Bag[])[1];
const drawn = (out: Bag): Bag => (second(out).filters as Bag[])[0].values as Bag;
const markup = (out: Bag): string => (second(out).inputs as Bag[])[0].html as string;

describe.each(ROUTES)('a repeat item reaching the sinks through %s', (_route, template) => {
  it('renders a clean item as given', () => {
    const out = expanded(template, values({ size: '40', label: 'fine', ink: 'green' }));

    expect(drawn(out)).toEqual({ fontsize: '40', text: 'fine' });
    expect(markup(out)).toBe('<p>fine</p>');
  });

  it('refuses filtergraph separators in a raw filter value, naming the item', () => {
    for (const hostile of HOSTILE) {
      const error = refusal(template, values({ size: hostile, label: 'x', ink: 'red' }));

      expect(['scope_unsafe_value', 'partial_variable_unsafe'], hostile).toContain(error.code);
      expect(error.message, hostile).toContain('rows[1].size');
    }
  });

  it('keeps every character of drawn text', () => {
    for (const hostile of [...HOSTILE, "It's 100%, [ok]: a=b"]) {
      expect(drawn(expanded(template, values({ size: '4', label: hostile, ink: 'red' }))).text, hostile).toBe(hostile);
    }
  });

  it('escapes markup in an html layer', () => {
    expect(markup(expanded(template, values({ size: '4', label: MARKUP, ink: 'red' })))).toBe(`<p>${ESCAPED}</p>`);
  });

  it('refuses what could rewrite the styles, naming the item', () => {
    const error = refusal(template, values({ size: '4', label: 'x', ink: 'red; } body { color: blue' }));

    expect(['scope_unsafe_value', 'partial_variable_unsafe']).toContain(error.code);
    expect(error.message).toContain('rows[1].ink');
  });

  it('refuses a placeholder a later pass would fill, naming the item', () => {
    const error = refusal(template, values({ size: '4', label: '{{ other }}', ink: 'red' }));

    expect(error.code).toBe('scope_placeholder_in_value');
    expect(error.message).toContain('rows[1].label');
  });

  it('draws a placeholder nothing fills as it is', () => {
    expect(drawn(expanded(template, values({ size: '4', label: 'a {{x}}', ink: 'red' }))).text).toBe('a {{x}}');
  });
});

describe('a repeat item in authored markup and attributes', () => {
  const section = (html: string): Bag =>
    descriptor([
      {
        name: 'row',
        repeat: { over: 'rows' },
        type: 'color_background',
        options: { duration: 1, backgroundColor: '#000000' },
        inputs: [layer(html)],
      },
    ]);

  it('escapes a whole-string placeholder in html instead of placing it', () => {
    expect(markup(expanded(section(item('label')), values({ label: MARKUP })))).toBe(ESCAPED);
  });

  it('refuses a value that could leave a style attribute or an unquoted attribute', () => {
    const styled = refusal(
      section(`<p style="color: ${item('ink')}">x</p>`),
      values({ ink: 'red; background: url(x)' })
    );
    const unquoted = refusal(section(`<p class=${item('ink')}>x</p>`), values({ ink: 'a onclick=1' }));

    expect(styled.message).toContain('rows[1].ink');
    expect(unquoted.message).toContain('rows[1].ink');
  });

  it('refuses separators in a filter value and a filter type written by the item', () => {
    const filtered = (filter: Bag): Bag =>
      descriptor([
        {
          name: 'row',
          repeat: { over: 'rows' },
          type: 'color_background',
          options: { duration: 1, backgroundColor: '#000000' },
          filters: [filter],
        },
      ]);

    expect(refusal(filtered({ type: 'scale', value: item('size') }), values({ size: '2:-2,drawbox' }))).toMatchObject({
      code: 'scope_unsafe_value',
      path: 'sections[0].filters[0].value',
    });
    expect(refusal(filtered({ type: item('size') }), values({ size: 'scale,drawbox' })).code).toBe(
      'scope_unsafe_value'
    );
  });
});

describe('a nested repeat', () => {
  const tagged = {
    global: {
      orientation: 'landscape',
      fields: {
        rows: {
          type: 'list',
          items: { type: 'object', properties: { tags: { type: 'list', items: { type: 'text' } } } },
        },
      },
    },
    sections: [
      {
        type: 'partial',
        repeat: { over: 'rows' },
        sections: [
          {
            name: 'tag',
            repeat: { over: 'item.tags', as: 'tag' },
            type: 'color_background',
            options: { duration: 1, backgroundColor: '#000000' },
            filters: [{ type: 'drawtext', values: { fontsize: '{{ tag }}', text: '{{ tag }}' } }],
          },
        ],
      },
    ],
  };

  it('names the inner item by its place in the content', () => {
    const error = refusal(tagged, { rows: [{ tags: ['3'] }, { tags: ['4', '5,drawbox'] }] });

    expect(error).toMatchObject({
      code: 'scope_unsafe_value',
      path: 'sections[0].sections[0].filters[0].values.fontsize',
    });
    expect(error.message).toContain('rows[1].tags[1]');
  });
});

describe('a repeat item forwarded through partial defaults and variants', () => {
  // The innermost partial does not escape: a raw filter value and markup, read from an object variable.
  const inner: Bag = {
    id: 'p',
    variables: { box: { s: 1, l: 'x' } },
    sections: [
      {
        name: 'one',
        type: 'color_background',
        options: { duration: 1, backgroundColor: '#000000' },
        filters: [{ type: 'scale', value: '{{ box.s }}' }],
        inputs: [layer('<p>{{ box.l }}</p>')],
      },
    ],
  };
  const forwarded = { s: '{{ size }}', l: '{{ label }}' };
  const whole = { box: '{{ fwd }}' };
  const byPath = { box: { s: '{{ fwd.s }}', l: '{{ fwd.l }}' } };

  // `outer` hands the item to `p` through its own default object (or a variant's).
  function outer(escape: boolean, handed: Bag, variant = false): Bag {
    return {
      id: 'outer',
      ...(escape && { escape: true }),
      variables: { size: 1, label: 'x', fwd: variant ? { s: 2, l: 'y' } : forwarded },
      ...(variant && { variants: { v: { fwd: forwarded } } }),
      sections: [{ type: 'partial', ref: 'p', variables: handed }],
    };
  }

  const top = (variant = false): Bag => ({
    type: 'partial',
    ref: 'outer',
    repeat: { over: 'rows' },
    variables: { size: item('size'), label: item('label') },
    ...(variant && { variant: 'v' }),
  });

  // Three levels: outer → mid (which forwards again through its own default) → p.
  const mid: Bag = {
    id: 'mid',
    variables: { box: { s: 1, l: 'x' }, again: { s: '{{ box.s }}', l: '{{ box.l }}' } },
    sections: [{ type: 'partial', ref: 'p', variables: { box: '{{ again }}' } }],
  };
  const threeLevels = (escape: boolean): Bag =>
    descriptor(
      [top()],
      [{ ...outer(escape, whole), sections: [{ type: 'partial', ref: 'mid', variables: whole }] }, mid, inner]
    );

  const FORWARDS: Array<[string, Bag]> = [
    ['a whole default object, outer does not escape', descriptor([top()], [outer(false, whole), inner])],
    ['a whole default object, outer escapes', descriptor([top()], [outer(true, whole), inner])],
    ['paths into a default object, outer does not escape', descriptor([top()], [outer(false, byPath), inner])],
    ['paths into a default object, outer escapes', descriptor([top()], [outer(true, byPath), inner])],
    ['a variant object', descriptor([top(true)], [outer(false, whole, true), inner])],
    ['three partial levels, outer does not escape', threeLevels(false)],
    ['three partial levels, outer escapes', threeLevels(true)],
  ];

  const at = (out: Bag): Bag => (out.sections as Bag[])[1];

  describe.each(FORWARDS)('through %s', (_route, template) => {
    it('refuses filtergraph separators in the raw filter value, naming the item', () => {
      const error = refusal(template, values({ size: '2:-2,drawbox=c=red', label: 'ok' }));

      expect(error.code).toBe('partial_variable_unsafe');
      expect(error.message).toContain('rows[1].size');
    });

    it('escapes markup in the html layer', () => {
      const out = expanded(template, values({ size: '4', label: MARKUP }));

      expect((at(out).inputs as Bag[])[0].html as string).toBe(`<p>${ESCAPED}</p>`);
      expect((at(out).filters as Bag[])[0].value as string).toBe('4');
    });
  });
});

describe('a repeat item placed whole', () => {
  const card = {
    type: 'object',
    properties: {
      name: { type: 'text' },
      type: { type: 'text' },
      width: { type: 'number' },
      height: { type: 'number' },
      html: { type: 'text' },
    },
  };
  const placedFields = {
    rows: { type: 'list', items: { type: 'object', properties: { card, cards: { type: 'list', items: card } } } },
  };
  const section = (inputs: unknown): Bag => ({
    global: { orientation: 'landscape', fields: placedFields },
    sections: [
      {
        name: 'row',
        repeat: { over: 'rows' },
        type: 'color_background',
        options: { duration: 1, backgroundColor: '#000000' },
        inputs,
      },
    ],
  });
  const layerOf = (html: string) => ({ name: 'l', type: 'html', width: 10, height: 10, html });
  const rowsWith = (row: Bag) => ({ rows: [{ card: layerOf('<i>ok</i>'), cards: [] }, row] });

  it('escapes the html of an object placed whole as a layer', () => {
    const out = expanded(section(['{{ item.card }}']), rowsWith({ card: layerOf(MARKUP), cards: [] }));

    expect(markup(out)).toBe(ESCAPED);
  });

  it('escapes the html of each object of a list placed whole', () => {
    const out = expanded(section('{{ item.cards }}'), rowsWith({ card: layerOf('x'), cards: [layerOf(MARKUP)] }));

    expect(markup(out)).toBe(ESCAPED);
  });
});

describe('a repeat item reaching a nested ref built from placeholders', () => {
  const inner: Bag = {
    id: 'p',
    variables: { box: { s: 1, l: 'x', c: 'blue' } },
    sections: [
      {
        name: 'one',
        type: 'color_background',
        options: { duration: 1, backgroundColor: '#000000' },
        filters: [{ type: 'scale', value: '{{ box.s }}' }],
        inputs: [layer('<p>{{ box.l }}</p>', '.a { color: {{ box.c }} }')],
      },
    ],
  };
  const fwd = { s: '{{ size }}', l: '{{ label }}', c: '{{ ink }}' };
  const top = (variables: Bag = { size: item('size'), label: item('label'), ink: item('ink') }): Bag => ({
    type: 'partial',
    ref: 'outer',
    repeat: { over: 'rows' },
    variables,
  });
  const outer = (escape: boolean, nested: Bag, extra: Bag = {}): Bag => ({
    id: 'outer',
    ...(escape && { escape: true }),
    variables: { size: 1, label: 'x', ink: 'blue', ...extra },
    sections: [nested],
  });

  // `variables` of the nested ref is one placeholder; its `type` is one; its `type` comes from the item.
  const wholeVariables = (escape: boolean): Bag =>
    descriptor(
      [top()],
      [outer(escape, { type: 'partial', ref: 'p', variables: '{{ fwd }}' }, { fwd: { box: fwd } }), inner]
    );
  const typed = (escape: boolean): Bag =>
    descriptor(
      [top()],
      [
        outer(escape, { type: '{{ kind }}', ref: 'p', variables: { box: '{{ fwd }}' } }, { fwd, kind: 'partial' }),
        inner,
      ]
    );
  const typedByItem = (escape: boolean): Bag =>
    descriptor(
      [top({ size: item('size'), label: item('label'), ink: item('ink'), kind: item('v') })],
      [outer(escape, { type: '{{ kind }}', ref: 'p', variables: { box: '{{ fwd }}' } }, { fwd, kind: 'x' }), inner]
    );

  const SHAPES: Array<[string, Bag]> = [
    ['variables as one placeholder, outer does not escape', wholeVariables(false)],
    ['variables as one placeholder, outer escapes', wholeVariables(true)],
    ['type as a placeholder, outer does not escape', typed(false)],
    ['type as a placeholder, outer escapes', typed(true)],
  ];
  const row = (extra: Bag): Bag => ({
    rows: [
      { size: '3', label: 'ok', ink: 'red', v: 'partial' },
      { size: '3', label: 'ok', ink: 'red', v: 'partial', ...extra },
    ],
  });
  const withV = {
    rows: { ...rows, items: { ...rows.items, properties: { ...rows.items.properties, v: { type: 'text' } } } },
  };
  const typedFields = (template: Bag): Bag => ({
    ...template,
    global: { ...(template.global as Bag), fields: { ...fields, ...withV } },
  });
  const at = (out: Bag): Bag => (out.sections as Bag[])[1];

  describe.each(SHAPES)('%s', (_shape, authored) => {
    const template = typedFields(authored);

    it('refuses filtergraph separators in the raw filter value', () => {
      expect(refusal(template, row({ size: '2:-2,drawbox=c=red' })).message).toContain('rows[1].size');
    });

    it('escapes markup in the html layer', () => {
      expect((at(expanded(template, row({ label: MARKUP }))).inputs as Bag[])[0].html as string).toBe(
        `<p>${ESCAPED}</p>`
      );
    });

    it('refuses a css breakout', () => {
      expect(refusal(template, row({ ink: 'red; } body { color: blue' })).message).toContain('rows[1].ink');
    });
  });

  // R21: content may not make a node a partial ref, whatever the values it hands on.
  it.each([false, true])('refuses a type the item sets to partial (outer escapes: %s)', (escape) => {
    expect(refusal(typedFields(typedByItem(escape)), row({ size: '4' }))).toMatchObject({ code: 'content_structure' });
  });
});

describe('content never supplies structure', () => {
  const T = { type: 'text' };
  const box = { type: 'object', properties: { s: T, l: T, c: T } };
  const shaped = {
    rows: {
      type: 'list',
      items: {
        type: 'object',
        properties: {
          rf: { type: 'object', properties: { type: T, ref: T, variables: { type: 'object', properties: { box } } } },
          sec: { type: 'object', properties: { name: T, type: T } },
        },
      },
    },
  };
  const inner: Bag = {
    id: 'p',
    variables: { box: { s: 1, l: 'x', c: 'blue' } },
    sections: [
      {
        name: 'one',
        type: 'color_background',
        options: { duration: 1, backgroundColor: '#000000' },
        filters: [{ type: 'scale', value: '{{ box.s }}' }],
        inputs: [layer('<p>{{ box.l }}</p>', '.a { color: {{ box.c }} }')],
      },
    ],
  };
  const ref = (s: string) => ({ type: 'partial', ref: 'p', variables: { box: { s, l: 'ok', c: 'red' } } });
  const given = (rf: Bag): Bag => ({ rows: [{ rf: ref('1') }, { rf }] });
  const top: Bag = { type: 'partial', ref: 'outer', repeat: { over: 'rows' }, variables: { sec: '{{ item.rf }}' } };
  const build = (partials: Bag[]): Bag => ({
    global: { orientation: 'landscape', fields: shaped },
    partials,
    sections: [top],
  });

  const ROUTES: Array<[string, Bag]> = [
    ['placed directly', build([{ id: 'outer', variables: { sec: null }, sections: ['{{ sec }}'] }, inner])],
    [
      'placed by an escaping partial',
      build([{ id: 'outer', escape: true, variables: { sec: null }, sections: ['{{ sec }}'] }, inner]),
    ],
    [
      'handed through a middle partial',
      build([
        {
          id: 'outer',
          variables: { sec: null },
          sections: [{ type: 'partial', ref: 'mid', variables: { sec: '{{ sec }}' } }],
        },
        { id: 'mid', variables: { sec: null }, sections: ['{{ sec }}'] },
        inner,
      ]),
    ],
  ];

  it.each(ROUTES)('refuses a partial ref that comes from the content, %s', (_route, template) => {
    for (const s of ['2:-2,drawbox=c=red', '1']) {
      const error = refusal(template, given(ref(s)));

      expect(error.message, s).toMatch(/rows\[\d\]\.rf/);
      expect(error.hint, s).toContain('ref');
    }
  });

  it('refuses a section that comes from the content, placed among the sections', () => {
    const template = {
      global: { orientation: 'landscape', fields: shaped },
      partials: [{ id: 'outer', variables: { sec: null }, sections: ['{{ sec }}'] }],
      sections: [{ type: 'partial', ref: 'outer', repeat: { over: 'rows' }, variables: { sec: '{{ item.sec }}' } }],
    };
    const error = refusal(template, { rows: [{ sec: { name: 'a', type: 'color_background' } }] });

    expect(error.message).toContain('rows[0].sec');
  });

  it('refuses a partial ref of content wherever a partial places it, not only as a section', () => {
    const place = () =>
      applyVariables({ slot: '{{ sec }}' }, { sec: ref('x') }, { content: new Map([['sec', 'rows[1].rf']]) });

    expect(place).toThrow(/content never supplies structure/);
  });
});

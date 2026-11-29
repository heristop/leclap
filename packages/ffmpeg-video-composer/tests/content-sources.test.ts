import { describe, it, expect } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveFields } from '@/core/fields';

// Every content source (a repeat item, a declared field, a scope value) is content: it never supplies structure,
// and it keeps its guards through pre-fill into nested partials, escaping or not (R20, R21).

type Bag = Record<string, unknown>;

const T = { type: 'text' };
const MARK = '<img src=x onerror=1>';
const ESCAPED = '&lt;img src=x onerror=1&gt;';
const RAW = '2:-2,drawbox=c=red';
const CSS = 'red; } body { color: blue';

// The inner partial does not escape: a raw filter value, markup and styles read from `box`.
const inner: Bag = {
  id: 'p',
  variables: { box: { s: 1, l: 'x', c: 'blue' } },
  sections: [
    {
      name: 'one',
      type: 'color_background',
      options: { duration: 1, backgroundColor: '#000000' },
      filters: [{ type: 'scale', value: '{{ box.s }}' }],
      inputs: [
        {
          name: 'c',
          type: 'html',
          width: 10,
          height: 10,
          html: '<p>{{ box.l }}</p>',
          css: '.a { color: {{ box.c }} }',
        },
      ],
    },
  ],
};

const box = { type: 'object', properties: { s: T, l: T, c: T } };
const refField = {
  type: 'object',
  properties: { type: T, ref: T, variables: { type: 'object', properties: { box } } },
};
const ref = (b: Bag) => ({ type: 'partial', ref: 'p', variables: { box: b } });
const okBox = { s: '1', l: 'ok', c: 'red' };

function template(fields: Bag, outer: Bag, variables: Bag, global: Bag = {}): Bag {
  return {
    global: { orientation: 'landscape', fields, ...global },
    partials: [outer, inner],
    sections: [{ type: 'partial', ref: 'outer', variables }],
  };
}

function expanded(descriptor: Bag, values: Bag): Bag {
  const result = expandSectionsSafe(descriptor, values);

  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return result.data as Bag;
}

function refusal(descriptor: Bag, values: Bag) {
  const result = expandSectionsSafe(descriptor, values);

  if (result.ok) throw new Error('expected the expansion to be refused');

  return result.error;
}

// What the build sees: expanded, then the field pass.
function fieldIssues(descriptor: Bag, values: Bag) {
  return resolveFields(expanded(descriptor, values), values).issues;
}

const last = (out: Bag): Bag => (out.sections as Bag[]).at(-1) as Bag;
describe('a declared field shaped as a partial ref', () => {
  const placing = (escape: boolean): Bag => ({
    id: 'outer',
    ...(escape && { escape: true }),
    variables: { sec: null },
    sections: ['{{ sec }}'],
  });

  it('is refused when an escaping partial places it as a section', () => {
    const error = refusal(template({ rf: refField }, placing(true), { sec: '{{ rf }}' }), {
      rf: ref({ ...okBox, s: RAW }),
    });

    expect(error.code).toBe('content_structure');
    expect(error.message).toContain('rf');
  });

  it('is refused by the field pass when a partial that does not escape places it as a section', () => {
    const issues = fieldIssues(template({ rf: refField }, placing(false), { sec: '{{ rf }}' }), {
      rf: ref({ ...okBox, s: RAW }),
    });

    expect(issues.map((issue) => issue.code)).toContain('content_structure');
  });
});

describe('declared text fields handed on to a nested partial that does not escape', () => {
  const fields = { s: T, lab: T, ink: T };
  const forwarding = (escape: boolean): Bag => ({
    id: 'outer',
    ...(escape && { escape: true }),
    variables: { s: '1', lab: 'x', ink: 'blue' },
    sections: [{ type: 'partial', ref: 'p', variables: { box: { s: '{{ s }}', l: '{{ lab }}', c: '{{ ink }}' } } }],
  });
  const given = { s: '{{ s }}', lab: '{{ lab }}', ink: '{{ ink }}' };
  const values = (extra: Bag): Bag => ({ s: '1', lab: 'ok', ink: 'red', ...extra });

  it('keeps the guards when the outer partial escapes', () => {
    const descriptor = template(fields, forwarding(true), given);

    expect(refusal(descriptor, values({ s: RAW })).message).toContain('raw filter value');
    expect(refusal(descriptor, values({ s: RAW })).message).toContain('(s, lab, ink)');
    expect(refusal(descriptor, values({ ink: CSS })).message).toContain('css');
    expect((last(expanded(descriptor, values({ lab: MARK }))).inputs as Bag[])[0].html).toBe(`<p>${ESCAPED}</p>`);
  });

  it('keeps the guards when the outer partial does not escape (the field pass fills them)', () => {
    const descriptor = template(fields, forwarding(false), given);

    expect(fieldIssues(descriptor, values({ s: RAW }))).toContainEqual(
      expect.objectContaining({ code: 'field_type_mismatch', field: 's' })
    );
    expect(fieldIssues(descriptor, values({ ink: CSS }))).toContainEqual(
      expect.objectContaining({ code: 'field_type_mismatch', field: 'ink' })
    );
    expect(
      (
        last(resolveFields(expanded(descriptor, values({ lab: MARK })), values({ lab: MARK })).descriptor as Bag)
          .inputs as Bag[]
      )[0].html as string
    ).toBe(`<p>${ESCAPED}</p>`);
  });
});

describe('a scope value handed on to a nested partial that does not escape', () => {
  const scoped = { scopes: { evidence: { defaults: { s: '1', lab: 'x' } } } };
  const forwarding: Bag = {
    id: 'outer',
    escape: true,
    variables: { s: '1', lab: 'x' },
    sections: [{ type: 'partial', ref: 'p', variables: { box: { s: '{{ s }}', l: '{{ lab }}', c: 'red' } } }],
  };
  const descriptor = template({}, forwarding, { s: '{{ evidence.s }}', lab: '{{ evidence.lab }}' }, scoped);

  it('keeps the guards through the escaping partial', () => {
    expect(refusal(descriptor, { s: RAW }).code).toBe('partial_variable_unsafe');
    expect((last(expanded(descriptor, { lab: MARK })).inputs as Bag[])[0].html).toBe(`<p>${ESCAPED}</p>`);
  });
});

describe('content never makes a node a partial ref', () => {
  const rows = { type: 'list', items: { type: 'object', properties: { kind: T } } };

  it('refuses an item that sets the type of a repeated section to partial', () => {
    const descriptor = {
      global: { orientation: 'landscape', fields: { rows } },
      partials: [inner],
      sections: [{ name: 'r', repeat: { over: 'rows' }, type: '{{ item.kind }}', ref: 'p' }],
    };

    expect(refusal(descriptor, { rows: [{ kind: 'partial' }] }).code).toBe('content_structure');
  });

  it('refuses an item that sets the type of a template node to partial through a partial', () => {
    const outer = {
      id: 'outer',
      variables: { k: 'color_background' },
      sections: [{ name: 'z', type: '{{ k }}', ref: 'p', options: { duration: 1, backgroundColor: '#000000' } }],
    };
    const descriptor = {
      global: { orientation: 'landscape', fields: { rows } },
      partials: [outer, inner],
      sections: [{ type: 'partial', ref: 'outer', repeat: { over: 'rows' }, variables: { k: '{{ item.kind }}' } }],
    };

    expect(refusal(descriptor, { rows: [{ kind: 'partial' }] }).code).toBe('content_structure');
  });
});

describe('scope and project values filled after the partials expand', () => {
  const STYLE = 'red; background: url(http://x/a.png)';
  const ATTR = 'a onmouseover=alert(1)';
  const scoped = { scopes: { evidence: { defaults: { c: 'red' } } } };
  const section = (extra: Bag = {}): Bag => ({
    name: 's',
    type: 'color_background',
    options: { duration: 1, backgroundColor: '#000000' },
    ...extra,
  });
  const html = (markup: string, css = ''): Bag => ({
    name: 'c',
    type: 'html',
    width: 10,
    height: 10,
    html: markup,
    css,
  });
  const authored = (sections: unknown[], partials: Bag[] = []): Bag => ({
    global: { orientation: 'landscape', ...scoped },
    partials,
    sections,
  });
  const nonEscaping: Bag = {
    id: 'p',
    variables: { box: { c: 'blue' } },
    sections: [section({ inputs: [html('<p style="color: {{ box.c }}">x</p>', '.a { color: {{ box.c }} }')] })],
  };

  it.each([
    ['css', [section({ inputs: [html('<p>x</p>', '.a { color: {{ evidence.c }} }')] })], CSS],
    ['a style attribute', [section({ inputs: [html('<p style="color: {{ evidence.c }}">x</p>')] })], STYLE],
    ['an unquoted attribute', [section({ inputs: [html('<p class={{ evidence.c }}>x</p>')] })], ATTR],
    ['a raw filter value', [section({ filters: [{ type: 'scale', value: '{{ evidence.c }}' }] })], RAW],
    [
      'the css of a partial that does not escape',
      [{ type: 'partial', ref: 'p', variables: { box: { c: '{{ evidence.c }}' } } }],
      CSS,
    ],
  ])('refuses a hazard written into %s', (_sink, sections, value) => {
    const error = refusal(authored(sections as unknown[], [nonEscaping]), { c: value });

    expect(['scope_unsafe_value', 'partial_variable_unsafe']).toContain(error.code);
    expect(error.message).toContain('evidence.c');
  });

  it('refuses the same from the project file', () => {
    const descriptor = authored([section({ inputs: [html('<p>x</p>', '.a { color: {{ evidence.c }} }')] })]);
    const result = expandSectionsSafe(
      {
        ...descriptor,
        global: { orientation: 'landscape', scopes: { evidence: { project: 'evidence', defaults: {} } } },
      },
      {},
      { project: { evidence: { c: CSS } } }
    );

    expect(result).toMatchObject({ ok: false, error: { code: 'scope_unsafe_value' } });
  });

  it('escapes markup and keeps drawn text', () => {
    const out = expanded(
      authored([
        section({
          filters: [{ type: 'drawtext', values: { text: '{{ evidence.c }}' } }],
          inputs: [html('<p>{{ evidence.c }}</p>')],
        }),
      ]),
      { c: MARK }
    );

    expect((last(out).inputs as Bag[])[0].html).toBe(`<p>${ESCAPED}</p>`);
    expect(((last(out).filters as Bag[])[0].values as Bag).text).toBe(MARK);
  });

  it('escapes the markup of a list of layers placed whole', () => {
    const out = expanded(authored([section({ inputs: '{{ evidence.layers }}' })]), { layers: [html(MARK)] });

    expect((last(out).inputs as Bag[])[0].html).toBe(ESCAPED);
  });

  it.each([
    ['a section placed among the sections', [section(), '{{ evidence.sec }}'], { sec: section({ name: 'evil' }) }],
    [
      'a partial ref placed among the sections',
      [section(), '{{ evidence.sec }}'],
      { sec: { type: 'partial', ref: 'p' } },
    ],
    ['a type set to partial', [section({ type: '{{ evidence.k }}' })], { k: 'partial' }],
    ['a type assembled into partial', [section({ type: 'par{{ evidence.k }}' })], { k: 'tial' }],
  ])('refuses structure: %s', (_shape, sections, values) => {
    expect(refusal(authored(sections as unknown[], [nonEscaping]), values as Bag).code).toBe('content_structure');
  });

  it('refuses a section placed among the sections of a partial', () => {
    const partial = { id: 'z', sections: [section(), '{{ evidence.sec }}'] };

    expect(refusal(authored([{ type: 'partial', ref: 'z' }], [partial]), { sec: section({ name: 'evil' }) }).code).toBe(
      'content_structure'
    );
  });
});

describe('a type assembled into partial by interpolation', () => {
  const rows = { type: 'list', items: { type: 'object', properties: { a: T } } };
  const target = { id: 'p', sections: [{ name: 'in', type: 'color_background', options: { duration: 1 } }] };

  it.each([false, true])('is refused through a partial variable (partial escapes: %s)', (escape) => {
    const outer = {
      id: 'o',
      ...(escape && { escape: true }),
      variables: { k: 'x' },
      sections: [{ name: 'z', type: 'par{{ k }}', ref: 'p' }],
    };
    const descriptor = {
      global: { orientation: 'landscape', fields: { rows } },
      partials: [outer, target],
      sections: [{ type: 'partial', ref: 'o', repeat: { over: 'rows' }, variables: { k: '{{ item.a }}' } }],
    };

    expect(refusal(descriptor, { rows: [{ a: 'tial' }] }).code).toBe('content_structure');
  });

  it('is refused by the field pass', () => {
    const descriptor = {
      global: { orientation: 'landscape', fields: { c: T } },
      partials: [target],
      sections: [{ name: 'z', type: 'par{{ c }}', ref: 'p' }],
    };

    expect(fieldIssues(descriptor, { c: 'tial' })).toContainEqual(
      expect.objectContaining({ code: 'content_structure' })
    );
  });
});

describe('a scope default the template wrote itself', () => {
  const footer = { html: '<b>{{ x }}</b>', css: '.a { color: red }' };
  const descriptor = {
    global: {
      orientation: 'landscape',
      scopes: { evidence: { defaults: { footer } } },
      footer: '{{ evidence.footer }}',
    },
    sections: [],
  };

  it('goes in as written, while the same keys from the content are guarded', () => {
    expect((expanded(descriptor, {}).global as Bag).footer).toEqual(footer);
    expect(refusal(descriptor, { footer: { css: CSS } }).code).toBe('scope_unsafe_value');
    expect(((expanded(descriptor, { footer: { html: MARK } }).global as Bag).footer as Bag).html).toBe(ESCAPED);
  });
});

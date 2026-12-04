import { describe, it, expect } from 'vitest';
import { assertEffectsResolved, expandPartials, expandPartialsSafe } from '@/core/partials';
import { PartialSectionSchema } from '@/schemas/section.schemas';
import { TemplatePartialSchema } from '@/schemas/partial.schemas';

type Descriptor = Parameters<typeof expandPartials>[0];
type Bag = Record<string, unknown>;

const descriptor = (partial: Bag, refVariables?: Bag): Descriptor =>
  ({
    partials: [{ id: 'p', ...partial }],
    sections: [{ type: 'partial', ref: 'p', ...(refVariables && { variables: refVariables }) }],
  }) as unknown as Descriptor;

const expand = (partial: Bag, refVariables?: Bag): Bag =>
  expandPartials(descriptor(partial, refVariables)).sections?.[0] as unknown as Bag;

const refusal = (partial: Bag, refVariables?: Bag) => {
  const result = expandPartialsSafe(descriptor(partial, refVariables));

  if (result.ok) throw new Error('expected the expansion to be refused');

  return result.error;
};

const html = (markup: string, css?: string): Bag => ({
  name: 's',
  inputs: [{ type: 'html', html: markup, ...(css !== undefined && { css }) }],
});

const layer = (section: Bag): Bag => (section.inputs as Bag[])[0];

describe('partial variables: expansion budget', () => {
  // Each level names the next twice, so the output doubles per level: 30 levels would be a billion nodes.
  const doubling = (levels: number, leaf: (next: string) => unknown): Bag =>
    Object.fromEntries(
      Array.from({ length: levels }, (_, index) => [`v${index}`, index === levels - 1 ? ['x'] : leaf(`v${index + 1}`)])
    );

  it('refuses a typed variable that doubles at every level instead of building it', () => {
    const variables = doubling(30, (next) => [`{{ ${next} }}`, `{{ ${next} }}`]);
    const started = Date.now();
    const error = refusal({ variables, sections: [{ name: 's', list: '{{ v0 }}' }] });

    expect(error).toMatchObject({ code: 'partial_variables_too_large', path: 'sections[0]' });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('refuses text that doubles through paths', () => {
    const variables = doubling(30, (next) => ({ t: `{{ ${next}.t }}{{ ${next}.t }}` }));

    variables.v29 = { t: 'x' };

    expect(refusal({ variables, sections: [{ name: 's', text: 'a {{ v0.t }}' }] }).code).toBe(
      'partial_variables_too_large'
    );
  });

  it('refuses variables nested deeper than the limit', () => {
    const variables = Object.fromEntries(
      Array.from({ length: 80 }, (_, index) => [`v${index}`, index === 79 ? [1] : [`{{ v${index + 1} }}`]])
    );

    expect(refusal({ variables, sections: [{ name: 's', list: '{{ v0 }}' }] }).code).toBe('partial_variables_too_deep');
  });

  it('expands an ordinary typed partial untouched by the budget', () => {
    const out = expand({
      variables: { a: { list: ['{{ b }}', '{{ b }}'] }, b: { n: 1 } },
      sections: [{ name: 's', a: '{{ a }}' }],
    });

    expect(out.a).toEqual({ list: [{ n: 1 }, { n: 1 }] });
  });
});

describe('partial variables: schema', () => {
  it('accepts null, a number, a list and an object in the variables of a ref', () => {
    const ref = {
      type: 'partial',
      ref: 'p',
      variables: { hold: null, seconds: 6, on: true, rect: [1, 2, 3, 4], focus: { rect: [1, 2, 3, 4] }, title: 'a' },
    };

    expect(PartialSectionSchema.safeParse(ref).success).toBe(true);
  });

  it('refuses a variable that is not JSON data', () => {
    const parsed = PartialSectionSchema.safeParse({
      type: 'partial',
      ref: 'p',
      variables: { at: undefined, f: () => 1 },
    });

    expect(parsed.success).toBe(false);
  });

  it('accepts escape on a partial definition and nothing but a boolean there', () => {
    expect(TemplatePartialSchema.safeParse({ id: 'p', escape: true, sections: [] }).success).toBe(true);
    expect(TemplatePartialSchema.safeParse({ id: 'p', escape: 'yes', sections: [] }).success).toBe(false);
  });
});

describe('partial variables: escaping is opt-in', () => {
  const markup = '<p class="t">{{ title }}</p>';

  it('writes a value raw into html when the partial does not ask for escaping', () => {
    const out = expand({ variables: { title: 'x' }, sections: [html(markup)] }, { title: 'Tom &amp; <b>Jerry</b>' });

    expect(layer(out).html).toBe('<p class="t">Tom &amp; <b>Jerry</b></p>');
  });

  it('writes a value raw for an inline partial, which has no definition', () => {
    const inline = {
      sections: [{ type: 'partial', sections: [html(markup)], variables: { title: '<i>x</i>' } }],
    } as unknown as Descriptor;

    expect(layer(expandPartials(inline).sections?.[0] as unknown as Bag).html).toBe('<p class="t"><i>x</i></p>');
  });

  it('escapes markup and braces in html when the partial sets escape', () => {
    const out = expand(
      {
        escape: true,
        variables: { title: 'x', n: 3 },
        sections: [{ ...html(`${markup}<i>{{ n }}</i>`), label: '{{ title }}' }],
      },
      { title: 'Tom & <b>{{ secret }}</b>' }
    );

    expect(layer(out).html).toBe(
      '<p class="t">Tom &amp; &lt;b&gt;&#123;&#123; secret &#125;&#125;&lt;/b&gt;</p><i>3</i>'
    );
    expect(out.label).toBe('Tom & <b>{{ secret }}</b>');
  });

  it('escapes the default of the partial too, and a quoted attribute', () => {
    const out = expand({
      escape: true,
      variables: { title: 'a "b" <c>' },
      sections: [html('<p title="{{ title }}">{{ title }}</p>')],
    });

    expect(layer(out).html).toBe('<p title="a &quot;b&quot; &lt;c&gt;">a &quot;b&quot; &lt;c&gt;</p>');
  });

  it('treats every string of a typed value the ref gives as a value, never as markup', () => {
    const out = expand(
      {
        escape: true,
        variables: { card: { type: 'html', html: '<b>{{ title }}</b>' }, title: 't' },
        sections: [{ name: 's', inputs: ['{{ card }}'] }],
      },
      { card: { type: 'html', html: '<script>{{ title }}</script>' } }
    );

    expect(layer(out).html).toBe('&lt;script&gt;&#123;&#123; title &#125;&#125;&lt;/script&gt;');
  });

  it('keeps the markup a typed default of the partial holds, escaping only the values inside', () => {
    const out = expand(
      {
        escape: true,
        variables: { card: { type: 'html', html: '<b>{{ title }}</b>' }, title: 't' },
        sections: [{ name: 's', inputs: ['{{ card }}'] }],
      },
      { title: 'a < b' }
    );

    expect(layer(out).html).toBe('<b>a &lt; b</b>');
  });
});

describe('partial variables: css and attribute refusals', () => {
  const css = '.t { color: {{ ink }}; font: 400 {{ size }}px {{ font }} }';
  const partial = (sections: Bag[]): Bag => ({
    escape: true,
    variables: { ink: '#fff', size: 20, font: '"Roboto Mono"', src: 'a.png' },
    sections,
  });

  it('writes plain values into css', () => {
    const out = expand(partial([html('<p class="t">x</p>', css)]), { ink: 'rgba(1, 2, 3, 0.5)' });

    expect(layer(out).css).toBe('.t { color: rgba(1, 2, 3, 0.5); font: 400 20px "Roboto Mono" }');
  });

  it.each([
    ['a closing brace', 'red } body { color: blue'],
    ['a semicolon', 'red; background: blue'],
    ['an angle bracket', 'red</style>'],
    ['url(', 'URL(http://x/y.png)'],
    ['an escape', String.raw`\75rl(x)`],
  ])('refuses a value with %s in css, naming the variable', (_name, ink) => {
    const error = refusal(partial([html('<p class="t">x</p>', css)]), { ink });

    expect(error).toMatchObject({ code: 'partial_variable_unsafe', path: 'sections[0]' });
    expect(error.message).toContain('"ink"');
    expect(error.message).toContain('css');
  });

  it('refuses the unsafe default of the partial as well', () => {
    const error = refusal({ escape: true, variables: { ink: 'red; x: y' }, sections: [html('<p>x</p>', css)] });

    expect(error.message).toContain('"ink"');
  });

  it('leaves css alone when the partial does not set escape', () => {
    const out = expand(
      { variables: { ink: '#fff', size: 1, font: 'a' }, sections: [html('<p>x</p>', css)] },
      {
        ink: 'red; x: y',
      }
    );

    expect(layer(out).css).toContain('red; x: y');
  });

  it.each([
    ['a space', 'a.png onload=x'],
    ['a brace', 'a{b'],
    ['an angle bracket', 'a>b'],
  ])('refuses a value with %s in an unquoted attribute', (_name, src) => {
    const error = refusal(partial([html('<img src={{ src }} class="i"><p>{{ src }}</p>')]), { src });

    expect(error).toMatchObject({ code: 'partial_variable_unsafe' });
    expect(error.message).toContain('"src"');
    expect(error.message).toContain('attribute');
  });

  it('writes a plain value into an unquoted attribute, and anything after the tag as text', () => {
    const out = expand(partial([html('<img src={{ src }}><p a="1">{{ ink }}</p>')]), { src: 'b.png', ink: 'a b; c' });

    expect(layer(out).html).toBe('<img src=b.png><p a="1">a b; c</p>');
  });

  it('refuses css syntax in a style attribute', () => {
    const error = refusal(partial([html('<p style="color: {{ ink }}">x</p>')]), { ink: 'red; background: url(x)' });

    expect(error.message).toContain('"ink"');
  });

  it('refuses a string of a typed value the ref gives under a css key', () => {
    const error = refusal(
      {
        escape: true,
        variables: { card: { type: 'html', html: '<p>x</p>', css: 'p { margin: 0 }' } },
        sections: [{ name: 's', inputs: ['{{ card }}'] }],
      },
      { card: { type: 'html', html: 'x', css: 'p { color: red }' } }
    );

    expect(error.message).toContain('"card"');
  });

  it('fills the css a typed default of the partial shares between layers', () => {
    const out = expand(
      {
        escape: true,
        variables: { ink: '#fff', styles: { text: '.t { color: {{ ink }} }' } },
        sections: [html('<p class="t">x</p>', '{{ styles.text }}')],
      },
      { ink: '#000' }
    );

    expect(layer(out).css).toBe('.t { color: #000 }');
    expect(
      refusal(
        {
          escape: true,
          variables: { ink: '#fff', styles: { text: '.t { color: {{ ink }} }' } },
          sections: [html('<p class="t">x</p>', '{{ styles.text }}')],
        },
        { ink: 'red } p { x: y' }
      ).message
    ).toContain('"ink"');
  });
});

describe('partial variables: paths', () => {
  it('fills what a path reads from the other variables', () => {
    const out = expand({
      variables: { before: '#f00', frame: { color: '{{ before }}', at: 'cue:hold + {{ delay }}' }, delay: 0.2 },
      sections: [{ name: 's', color: '{{ frame.color }}', at: '{{ frame.at }}', text: 'c={{ frame.color }}' }],
    });

    expect(out).toMatchObject({ color: '#f00', at: 'cue:hold + 0.2', text: 'c=#f00' });
  });

  it.each(['__proto__', 'constructor', 'toString', 'hold.__proto__', 'hold.constructor.name', 'list.length'])(
    'leaves {{ %s }} as written',
    (reference) => {
      const out = expand({
        variables: { hold: { at: 1 }, list: [1, 2] },
        sections: [{ name: 's', whole: `{{ ${reference} }}`, text: `a {{ ${reference} }}` }],
      });

      expect(out).toMatchObject({ whole: `{{ ${reference} }}`, text: `a {{ ${reference} }}` });
    }
  );

  it('reads a variable a ref names __proto__ as data, without touching the prototype', () => {
    const variables = JSON.parse('{ "__proto__": { "polluted": "yes" }, "title": "t" }') as Bag;
    const out = expand({ variables: { title: 'x' }, sections: [{ name: 's', title: '{{ title }}' }] }, variables);

    expect(out.title).toBe('t');
    expect(({} as Bag).polluted).toBeUndefined();
  });
});

describe('partial variables: $when', () => {
  const partial: Bag = {
    variables: {
      hold: { at: 1.7, for: 2.4 },
      highlight: true,
      product: 'ACME',
      frame: { $when: ['hold', 'highlight'], type: 'frame', until: 'cue:hold + {{ hold.for }}' },
      callout: { $when: 'frame', name: 'callout' },
      item: { $when: 'product', html: '<span>{{ product }}</span>' },
    },
    sections: [
      {
        name: 's',
        graphics: ['{{ frame }}'],
        inputs: ['{{ callout }}', { $when: 'product', name: 'inline' }],
        html: '<div>{{ item.html }}<i>x</i></div>',
        cue: '{{ hold.at }}',
      },
    ],
  };

  it('keeps an object whose variables are all present, without the key', () => {
    const out = expand(partial);

    expect(out.graphics).toEqual([{ type: 'frame', until: 'cue:hold + 2.4' }]);
    expect(out.inputs).toEqual([{ name: 'callout' }, { name: 'inline' }]);
    expect(out.html).toBe('<div><span>ACME</span><i>x</i></div>');
  });

  it('drops everything that depends on a null variable', () => {
    const out = expand(partial, { hold: null });

    expect(out.graphics).toEqual([]);
    expect(out.inputs).toEqual([{ name: 'inline' }]);
    expect(out).not.toHaveProperty('cue');
  });

  it('drops on false, and leaves no element behind in a string', () => {
    const out = expand(partial, { highlight: false, product: null });

    expect(out.graphics).toEqual([]);
    expect(out.inputs).toEqual([]);
    expect(out.html).toBe('<div><i>x</i></div>');
  });

  it('writes nothing for a path into a null variable inside a longer string', () => {
    const out = expand({ variables: { hold: null }, sections: [{ name: 's', text: 'x {{ hold.at }}' }] });

    expect(out.text).toBe('x ');
  });

  it('reads a list index past the end as absent in a $when, and leaves its placeholder as written', () => {
    const partial: Bag = {
      variables: { steps: ['a'] },
      sections: [
        {
          name: 's',
          inputs: [
            { $when: 'steps.0', name: 'first' },
            { $when: 'steps.1', name: 'second' },
            { $when: '!steps.1', name: 'noSecond' },
          ],
          text: 'x {{ steps.3 }}',
        },
      ],
    };
    const names = (section: Bag) => (section.inputs as Bag[]).map((input) => input.name);

    expect(names(expand(partial))).toEqual(['first', 'noSecond']);
    expect(names(expand(partial, { steps: ['a', 'b'] }))).toEqual(['first', 'second']);
    expect(expand(partial).text).toBe('x {{ steps.3 }}');
  });

  it('refuses a $when that names no variable or is not a name', () => {
    const unknown = refusal({ variables: { a: 1 }, sections: [{ name: 's', box: { $when: 'nope', x: 1 } }] });
    const invalid = refusal({ variables: { a: 1 }, sections: [{ name: 's', box: { $when: 3, x: 1 } }] });

    expect(unknown).toMatchObject({ code: 'partial_when_unknown', path: 'sections[0]' });
    expect(unknown.message).toContain('"nope"');
    expect(invalid.code).toBe('partial_when_invalid');
  });

  // "Does step 2 give a focus?" is a question about a list item, where optional keys live, as "is there a third
  // step?" is about the list: a key a list item lacks reads as absent. A key a plain object lacks is still a typo.
  it('reads a key a list item lacks as absent in a $when, and refuses one a plain object lacks', () => {
    const partial: Bag = {
      variables: { steps: [] },
      sections: [
        {
          name: 's',
          inputs: [
            { $when: 'steps.0.focus', name: 'firstFocus' },
            { $when: 'steps.1.focus', name: 'secondFocus' },
            { $when: '!steps.1.focus', name: 'secondPlain' },
          ],
        },
      ],
    };
    const names = (section: Bag) => (section.inputs as Bag[]).map((input) => input.name);
    const markGate: Bag = {
      variables: { cornerMark: null },
      sections: [{ name: 's', box: { $when: 'cornerMark.url', x: 1 } }],
    };

    expect(names(expand(partial, { steps: [{ at: 1, focus: { x: 1 } }, { at: 2 }] }))).toEqual([
      'firstFocus',
      'secondPlain',
    ]);
    expect(refusal(markGate, { cornerMark: {} })).toMatchObject({ code: 'partial_when_unknown' });
    expect(refusal({ ...markGate, variables: { cornerMark: {} } })).toMatchObject({ code: 'partial_when_unknown' });
  });

  it('compares a variable with a value, and negates a test with !', () => {
    const switches: Bag = {
      variables: { style: 'plain', framed: true, mark: null },
      sections: [
        {
          name: 's',
          inputs: [
            { $when: 'style=plain', name: 'plain' },
            { $when: 'style=kinetic', name: 'kinetic' },
            { $when: '!style=kinetic', name: 'notKinetic' },
            { $when: ['framed', '!mark'], name: 'noMark' },
            { $when: '!framed', name: 'unframed' },
          ],
        },
      ],
    };
    const names = (section: Bag) => (section.inputs as Bag[]).map((input) => input.name);

    expect(names(expand(switches))).toEqual(['plain', 'notKinetic', 'noMark']);
    expect(names(expand(switches, { style: 'kinetic', framed: false, mark: 'm.png' }))).toEqual([
      'kinetic',
      'unframed',
    ]);
    expect(names(expand(switches, { style: null }))).toEqual(['notKinetic', 'noMark']);
    expect(refusal({ variables: { a: 1 }, sections: [{ name: 's', box: { $when: '!nope=1', x: 1 } }] })).toMatchObject({
      code: 'partial_when_unknown',
    });
    expect(refusal({ variables: { a: 1 }, sections: [{ name: 's', box: { $when: 'a=', x: 1 } }] }).code).toBe(
      'partial_when_invalid'
    );
    // false and null read as absent, so a test against them could never hold: refused instead.
    for (const test of ['a=false', '!a=null']) {
      expect(refusal({ variables: { a: 1 }, sections: [{ name: 's', box: { $when: test, x: 1 } }] }).code).toBe(
        'partial_when_invalid'
      );
    }
  });

  it('refuses two variables that wait on each other', () => {
    const error = refusal({
      variables: { a: { $when: 'b', x: 1 }, b: { $when: 'a', x: 1 } },
      sections: [{ name: 's', a: '{{ a }}' }],
    });

    expect(error.code).toBe('partial_variables_too_deep');
  });
});

describe('partial variables: one budget for the whole expansion', () => {
  const doubling = (prefix: string, levels: number, leaf: unknown): Bag =>
    Object.fromEntries(
      Array.from({ length: levels }, (_, index) => [
        `${prefix}${index}`,
        index === levels - 1 ? leaf : [`{{ ${prefix}${index + 1} }}`, `{{ ${prefix}${index + 1} }}`],
      ])
    );

  it('refuses refs that fan out and each multiply, though every one stays under the limit alone', () => {
    // 2^8 inline refs, each doubling 13 levels: 4 million values out of a kilobyte.
    let ref: Bag = {
      type: 'partial',
      variables: doubling('w', 14, ['x']),
      sections: [{ name: 's', list: '{{ w0 }}' }],
    };

    for (let level = 0; level < 8; level++) {
      ref = { type: 'partial', variables: { r: ref }, sections: ['{{ r }}', '{{ r }}'] };
    }

    const outer = { sections: [ref] } as unknown as Descriptor;
    const started = Date.now();
    const result = expandPartialsSafe(outer);

    expect(!result.ok && result.error.code).toBe('partial_variables_too_large');
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('refuses a registry of partials that each include the next twice', () => {
    const partials = Array.from({ length: 30 }, (_, index) => ({
      id: `p${index}`,
      sections:
        index === 29
          ? [{ name: 's', type: 'form' }]
          : [
              { type: 'partial', ref: `p${index + 1}` },
              { type: 'partial', ref: `p${index + 1}` },
            ],
    }));
    const started = Date.now();
    const result = expandPartialsSafe({
      partials,
      sections: [{ type: 'partial', ref: 'p0' }],
    } as unknown as Descriptor);

    // Every ref is timed and validated on its way, so this one is slower than the others: seconds, not 2^30.
    expect(!result.ok && result.error.code).toBe('partial_variables_too_large');
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 20_000);

  it('refuses the same registry in the effect check, which walks the refs on its own', () => {
    const partials = Array.from({ length: 30 }, (_, index) => ({
      id: `p${index}`,
      sections:
        index === 29
          ? [{ name: 's', type: 'form' }]
          : [
              { type: 'partial', ref: `p${index + 1}` },
              { type: 'partial', ref: `p${index + 1}` },
            ],
    }));
    const started = Date.now();

    expect(() => assertEffectsResolved({ partials, sections: [{ type: 'partial', ref: 'p0' }] })).toThrow(
      /expand past/
    );
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('counts the text a multiplying list lands, not only its items', () => {
    // 2^15 items is under the value limit, but each lands a 1 000-character text: 32 MB once written out.
    const variables = { ...doubling('w', 16, ['{{ text }}']), text: 'x'.repeat(1000) };
    const error = refusal({ variables, sections: [{ name: 's', list: '{{ w0 }}' }] });

    expect(error.code).toBe('partial_variables_too_large');
  });

  it('refuses a chain of $when that asks for the next variable twice at every level', () => {
    const variables: Bag = Object.fromEntries(
      Array.from({ length: 30 }, (_, index) => [
        `g${index}`,
        index === 29 ? { x: 1 } : { $when: [`g${index + 1}`, `g${index + 1}`], x: 1 },
      ])
    );
    const started = Date.now();
    const error = refusal({ variables, sections: [{ name: 's', box: '{{ g0 }}' }] });

    expect(error.code).toBe('partial_variables_too_large');
    expect(Date.now() - started).toBeLessThan(2000);
  });

  // Inline refs that each write their parent's text 16 times: 4 characters become 67 million after six levels,
  // and two more levels reach gigabytes. Text variables alone are not charged to the typed budget.
  const textChain = (): Bag => {
    let ref: Bag = {
      type: 'partial',
      variables: { t6: '{{ t5 }}'.repeat(16) },
      sections: [{ name: 's', t: '{{ t6 }}' }],
    };

    for (let level = 5; level >= 1; level--) {
      ref = { type: 'partial', variables: { [`t${level}`]: `{{ t${level - 1} }}`.repeat(16) }, sections: [ref] };
    }

    return { type: 'partial', variables: { t0: 'xxxx' }, sections: [ref] };
  };

  it('refuses text-only nested inline refs that multiply their text at every level', () => {
    const started = Date.now();
    const result = expandPartialsSafe({ sections: [textChain()] } as unknown as Descriptor);

    expect(!result.ok && result.error).toMatchObject({ code: 'partial_expansion_too_large', path: 'sections[0]' });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('refuses the same text chain in the effect check', () => {
    expect(() => assertEffectsResolved({ sections: [textChain()] })).toThrow(/expand past/);
  });

  it('counts a text variable placed whole, once per place', () => {
    const list = Array.from({ length: 1500 }, () => '{{ text }}');
    const error = refusal({ variables: { text: 'x'.repeat(50_000) }, sections: [{ name: 's', list }] });

    expect(error.code).toBe('partial_expansion_too_large');
  });

  it('writes more than the character limit when only text variables are in play', () => {
    const text = 'x'.repeat(50_000);
    const out = expand({ variables: { text }, sections: [{ name: 's', big: '{{ text }}|'.repeat(100) }] });

    expect((out.big as string).length).toBe(100 * 50_001);
  });

  it('fills a tree deeper than the limit when only text variables are in play', () => {
    let tree: Bag = { title: '{{ title }}' };

    for (let level = 0; level < 100; level++) tree = { child: tree };

    let out = expand({ variables: { title: 'deep' }, sections: [{ name: 's', ...tree }] });

    for (let level = 0; level < 100; level++) out = out.child as Bag;

    expect(out.title).toBe('deep');
  });
});

describe('partial variables: $when without variables', () => {
  it('reports the name a $when asks for in a partial that has no variables', () => {
    const error = refusal({ sections: [{ name: 's', box: { $when: 'hold', x: 1 } }] });

    expect(error).toMatchObject({ code: 'partial_when_unknown', path: 'sections[0]' });
  });
});

describe('partial variables: more css refusals', () => {
  const partial = (markup: string, css?: string): Bag => ({
    escape: true,
    variables: { ink: '#fff' },
    sections: [html(markup, css)],
  });

  it.each([
    ['@import', '@import "http://x/y.css"'],
    ['image-set(', 'IMAGE-SET("x.png" 1x)'],
    ['expression(', 'expression(alert(1))'],
  ])('refuses %s in css', (name, ink) => {
    const error = refusal(partial('<p>x</p>', 'p { background: {{ ink }} }'), { ink });

    expect(error.code).toBe('partial_variable_unsafe');
    expect(error.message).toContain(name);
  });

  it('treats a value written inside a style element as css', () => {
    const markup = '<style>p { color: {{ ink }} }</style><p>{{ ink }}</p>';
    const error = refusal(partial(markup), { ink: 'red } p { color: blue' });

    expect(error.message).toContain('a style element');

    const after = expand(partial('<style>p { margin: 0 }</style><p>{{ ink }}</p>'), { ink: 'a; b' });

    expect(layer(after).html).toBe('<style>p { margin: 0 }</style><p>a; b</p>');
  });
});

// `$first` in the partial's own variables: the first case whose `$when` holds (a viewport's hold, else the house
// one). Template text only: a value the ref gives, or content, never chooses a case.
describe('partial variables: $first takes the first case that holds', () => {
  const holds: Bag = {
    variables: {
      own: null,
      house: 2.4,
      hold: {
        $first: [
          { $when: 'own', for: '{{ own }}' },
          { $when: 'house', for: '{{ house }}' },
        ],
      },
    },
    sections: [
      { name: 's', layout: { hold: '{{ hold }}', length: '{{ hold.for }}' }, inputs: [{ $when: 'hold', name: 'x' }] },
    ],
  };

  it('picks a case by its gate, reads it by path, and leaves the slot out when none holds', () => {
    expect(expand(holds).layout).toEqual({ hold: { for: 2.4 }, length: 2.4 });
    expect(expand(holds, { own: 9.3 }).layout).toEqual({ hold: { for: 9.3 }, length: 9.3 });

    const none = expand(holds, { house: null });

    expect(none.layout).toEqual({});
    expect(none.inputs).toEqual([]);
  });

  it('never lets a value the ref gives choose a case', () => {
    const given: Bag = {
      escape: true,
      variables: { pick: null },
      sections: [{ name: 's', layout: { pick: '{{ pick }}' } }],
    };

    expect(refusal(given, { pick: { $first: [{ $when: 'pick', x: 1 }] } })).toMatchObject({
      code: 'content_structure',
    });
  });
});

describe('partial variables: an empty text reads as absent in $when', () => {
  it('leaves out an element gated on a variable that is the empty string', () => {
    const copy: Bag = {
      variables: { desc: 'x', item: { $when: 'desc', html: '<p>{{ desc }}</p>' } },
      sections: [{ name: 's', html: '<div>{{ item.html }}</div>' }],
    };

    expect(expand(copy).html).toBe('<div><p>x</p></div>');
    expect(expand(copy, { desc: '' }).html).toBe('<div></div>');
  });
});

describe('partial variables: a $first holder', () => {
  const holder = (pick: Bag): Bag => ({
    variables: { off: null, on: 1, pick },
    sections: [{ name: 's', layout: { pick: '{{ pick }}' } }],
  });

  it('honours its own $when', () => {
    expect(expand(holder({ $when: 'off', $first: [{ x: 1 }] })).layout).toEqual({});
    expect(expand(holder({ $when: 'on', $first: [{ x: 1 }] })).layout).toEqual({ pick: { x: 1 } });
  });

  it('refuses a $first that is not a list, and keys beside it', () => {
    expect(refusal(holder({ $first: { x: 1 } })).code).toBe('partial_when_invalid');
    expect(refusal(holder({ $first: [{ x: 1 }], y: 2 })).code).toBe('partial_when_invalid');
  });
});

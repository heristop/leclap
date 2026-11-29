import { describe, it, expect } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveTemplate } from '@/services/resolve-template';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';

type Bag = Record<string, unknown>;

// A partial that escapes its values: copy lands in an html layer, a colour in its css, a number in a duration.
const card = (extra: Bag = {}): Bag => ({
  id: 'card',
  escape: true,
  variables: { headline: 'DEFAULT', seconds: 2, ink: '#111111', hold: { at: 1, for: 2 }, ...extra },
  sections: [
    {
      name: 'card',
      type: 'color_background',
      options: { duration: '{{ seconds }}', backgroundColor: '#000000' },
      cues: { hold: '{{ hold.at }}' },
      inputs: [
        {
          name: 'copy',
          type: 'html',
          width: 400,
          height: 100,
          html: '<p class="h">{{ headline }}</p>',
          css: '.h { color: {{ ink }} }',
        },
        { $when: 'hold', name: 'held', type: 'html', width: 10, height: 10, html: '<i>held</i>' },
      ],
    },
  ],
});

const template = (variables: Bag, global: Bag = {}, partial: Bag = card()): Bag => ({
  global: { orientation: 'landscape', ...global },
  partials: [partial],
  sections: [{ type: 'partial', ref: 'card', variables }],
});

const SCOPED = { scopes: { evidence: { project: 'house', defaults: { seconds: 3, fps: 30 } } } };

function expanded(descriptor: Bag, values?: Bag, project?: Bag): Bag {
  const result = expandSectionsSafe(descriptor, values, { project });

  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return result.data as Bag;
}

function refusal(descriptor: Bag, values?: Bag, project?: Bag) {
  const result = expandSectionsSafe(descriptor, values, { project });

  if (result.ok) throw new Error('expected the expansion to be refused');

  return result.error;
}

const section = (descriptor: Bag): Bag => (descriptor.sections as Bag[])[0];
const layers = (descriptor: Bag): Bag[] => section(descriptor).inputs as Bag[];

describe('pre-fill of partial ref variables', () => {
  it('fills a field into an escaping partial as a value, escaped where it lands', () => {
    const descriptor = template({ headline: '{{ title }}' }, { fields: { title: { type: 'text' } } });
    const out = expanded(descriptor, { title: 'Tom & <b>Jerry</b>' });

    expect(layers(out)[0].html).toBe('<p class="h">Tom &amp; &lt;b&gt;Jerry&lt;/b&gt;</p>');
  });

  it('gives a whole-string placeholder the type of its value', () => {
    const descriptor = template({ seconds: '{{ evidence.seconds }}', hold: '{{ evidence.hold }}' }, SCOPED);
    const out = expanded(descriptor, { hold: { at: 0.5, for: 1 } });

    expect((section(out).options as Bag).duration).toBe(3);
    expect(section(out).cues).toEqual({ hold: 0.5 });
  });

  it('drops a whole-string placeholder with no value, so the partial default applies', () => {
    const descriptor = template({ headline: '{{ evidence.headline }}', seconds: '{{ project.seconds }}' }, SCOPED);
    const out = expanded(descriptor, {});

    expect(layers(out)[0].html).toBe('<p class="h">DEFAULT</p>');
    expect((section(out).options as Bag).duration).toBe(2);
  });

  it('names a placeholder inside a longer string that has no value', () => {
    const descriptor = template({ headline: 'Ticket {{ evidence.ticket }}' }, SCOPED);
    const error = refusal(descriptor, {});

    expect(error.code).toBe('prefill_unresolved');
    expect(error.path).toBe('sections[0].variables.headline');
    expect(error.message).toContain('{{ evidence.ticket }}');
  });

  it('merges the project block under the content, over the template defaults', () => {
    const descriptor = template({ seconds: '{{ evidence.seconds }}', ink: '{{ evidence.theme.ink }}' }, SCOPED);
    const project = { house: { seconds: 4, theme: { ink: '#222222', other: 1 } } };

    expect((section(expanded(descriptor, {})).options as Bag).duration).toBe(3);
    expect((section(expanded(descriptor, {}, project)).options as Bag).duration).toBe(4);
    expect((section(expanded(descriptor, { seconds: 5 }, project)).options as Bag).duration).toBe(5);
    expect(layers(expanded(descriptor, { theme: { other: 2 } }, project))[0].css).toBe('.h { color: #222222 }');
  });

  it('passes null from the content on, so the feature and its dependants go', () => {
    const descriptor = template({ hold: '{{ evidence.hold }}' }, SCOPED);
    const project = { house: { hold: { at: 0.5, for: 1 } } };

    expect(layers(expanded(descriptor, {}, project))).toHaveLength(2);

    const off = expanded(descriptor, { hold: null }, project);

    expect(layers(off)).toHaveLength(1);
    expect(section(off).cues).toEqual({});
  });

  it('replaces lists and drops a list or object its placeholders left empty', () => {
    const partial = card({ rect: [1, 2], trim: { from: 0 } });
    const sections = (partial.sections as Bag[])[0];

    sections.layout = { rect: '{{ rect }}', trim: '{{ trim }}' };

    const variables = { rect: ['{{ evidence.x }}', '{{ evidence.y }}'], trim: { from: '{{ evidence.from }}' } };
    const descriptor = template(variables, SCOPED, partial);

    expect(section(expanded(descriptor, {})).layout).toEqual({ rect: [1, 2], trim: { from: 0 } });
    expect(section(expanded(descriptor, { x: 7, y: 8, from: 2 })).layout).toEqual({ rect: [7, 8], trim: { from: 2 } });
  });

  it('refuses a hostile value where it could rewrite the styles, and draws markup literally', () => {
    const descriptor = template({ headline: '{{ evidence.headline }}', ink: '{{ evidence.ink }}' }, SCOPED);

    expect(refusal(descriptor, { ink: 'red } </style>' }).code).toBe('partial_variable_unsafe');
    expect(refusal(descriptor, { ink: 'url(http://x)' }).code).toBe('partial_variable_unsafe');
    expect(layers(expanded(descriptor, { headline: '</style><script>{{ x }}' }))[0].html).toBe(
      '<p class="h">&lt;/style&gt;&lt;script&gt;&#123;&#123; x &#125;&#125;</p>'
    );
  });

  it('refuses a value that carries a placeholder a later pass would fill', () => {
    const descriptor = template({ headline: '{{ evidence.headline }}' }, SCOPED);
    const error = refusal(descriptor, { headline: 'see {{ project.secret }}' });

    expect(error.code).toBe('prefill_placeholder_in_value');
    expect(error.path).toBe('sections[0].variables.headline');
  });

  it('leaves a field placeholder alone in a partial that does not escape (filled by the field pass, as before)', () => {
    const partial = { ...card(), escape: undefined };
    const descriptor = template({ headline: '{{ title }}' }, { fields: { title: { type: 'text' } } }, partial);

    expect(layers(expanded(descriptor, { title: 'A & B' }))[0].html).toBe('<p class="h">{{ title }}</p>');
  });

  it('leaves placeholders of other names and a template without placeholders untouched', () => {
    const descriptor = template({ headline: '{{ someVariable }}' });
    const plain = template({ headline: 'Plain' });

    expect(layers(expanded(descriptor))[0].html).toBe('<p class="h">&#123;&#123; someVariable &#125;&#125;</p>');
    expect(layers(expanded(plain))[0].html).toBe('<p class="h">Plain</p>');
  });

  it('fills the repeat item typed and drops what the item does not have', () => {
    const fields = {
      views: {
        type: 'list',
        items: { type: 'object', properties: { name: { type: 'text' }, seconds: { type: 'number' } } },
      },
    };
    const descriptor = {
      ...template({}, { fields }),
      sections: [
        {
          type: 'partial',
          ref: 'card',
          prefix: 'v_{{ item.name }}_',
          repeat: { over: 'views' },
          variables: { headline: '{{ item.name }}', seconds: '{{ item.seconds }}' },
        },
      ],
    };
    const out = expanded(descriptor, { views: [{ name: 'desktop', seconds: 5 }, { name: 'mobile' }] });
    const [first, second] = out.sections as Bag[];

    expect([first.name, second.name]).toEqual(['v_desktop_card', 'v_mobile_card']);
    expect([(first.options as Bag).duration, (second.options as Bag).duration]).toEqual([5, 2]);
  });
});

describe('a repeated ref validated without values', () => {
  const fields = {
    views: {
      type: 'list',
      items: {
        type: 'object',
        properties: { name: { type: 'text', required: true }, seconds: { type: 'number', min: 1 } },
      },
    },
  };
  const repeated = (prefix: string, name?: string): Bag => ({
    ...template({}, { fields }),
    sections: [
      { type: 'partial', ref: 'card', prefix, repeat: { over: 'views' }, variables: { seconds: '{{ item.seconds }}' } },
      ...(name === undefined
        ? []
        : [
            {
              name,
              type: 'color_background',
              repeat: { over: 'views' },
              options: { duration: 1, backgroundColor: '#000000' },
            },
          ]),
    ],
  });

  it('names a copy by its index where the stand-in item has no text for the name', () => {
    const out = expanded(repeated('v_{{ item.name }}_', 'solo_{{ item.name }}'));

    expect((out.sections as Bag[]).map((entry) => entry.name)).toEqual(['v_0_card', 'solo_0']);
    expect(new BaseTemplateValidator().validateTemplate(repeated('v_{{ item.name }}_')).errors ?? []).toEqual([]);
  });

  it('says what the object is for when a key it does not declare is given', () => {
    const described = {
      views: {
        type: 'list',
        items: {
          type: 'object',
          properties: {
            freeze: {
              type: 'object',
              description: 'Where it holds. The duration is motion.hold.',
              properties: { at: { type: 'number' } },
            },
          },
        },
      },
    };
    const descriptor = { ...template({}, { fields: described }), sections: repeated('v_{{ item.index }}_').sections };
    const result = new BaseTemplateValidator().validateTemplate(descriptor, {
      fields: { views: [{ freeze: { at: 1, hold: 2 } }] },
    });

    expect(result.errors?.[0]).toMatchObject({ code: 'field_unknown_key' });
    expect(result.errors?.[0].message).toContain('views[0].freeze.hold: unknown key (declared keys: at)');
    expect(result.errors?.[0].message).toContain('The duration is motion.hold.');
  });

  it('reports the field, not an empty repeat, when the list does not fit its type', () => {
    const result = new BaseTemplateValidator().validateTemplate(repeated('v_{{ item.name }}_'), {
      fields: { views: [{ name: 'a', second: 2 }] },
    });

    expect(result.errors?.[0]).toMatchObject({ code: 'field_unknown_key', path: 'global.fields.views' });
    expect(result.errors?.[0].message).toContain('views[0].second');
  });
});

describe('merged scopes outside partial refs', () => {
  const shell = (global: Bag): Bag => ({
    global: { orientation: 'landscape', ...SCOPED, ...global },
    sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
  });

  it('fills a global setting from the scope, typed', () => {
    const out = expanded(shell({ fps: '{{ evidence.fps }}' }), {}, { house: { fps: 25 } });

    expect((out.global as Bag).fps).toBe(25);
  });

  it('drops a setting whose value is null or missing', () => {
    const out = expanded(shell({ watermark: '{{ evidence.watermark }}', poster: '{{ evidence.poster }}' }), {
      watermark: null,
    });

    expect(out.global).not.toHaveProperty('watermark');
    expect(out.global).not.toHaveProperty('poster');
  });

  it('fills project values into the defaults and gates an object on a path of the scope', () => {
    const scopes = {
      evidence: {
        project: 'house',
        defaults: { watermark: { $when: 'watermark.url', url: '{{ project.brand.logo }}', scale: 0.08 } },
      },
    };
    const descriptor = shell({ scopes, watermark: '{{ evidence.watermark }}' });

    expect(expanded(descriptor, {}).global).not.toHaveProperty('watermark');
    expect((expanded(descriptor, {}, { brand: { logo: '/a/logo.png' } }).global as Bag).watermark).toEqual({
      url: '/a/logo.png',
      scale: 0.08,
    });
    expect((expanded(descriptor, { watermark: { url: 'b.png' } }).global as Bag).watermark).toEqual({
      url: 'b.png',
      scale: 0.08,
    });
  });
});

describe('a gated default that names its own scope', () => {
  const shell = (global: Bag): Bag => ({
    global: { orientation: 'landscape', ...global },
    sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
  });
  const scopes = {
    evidence: {
      project: 'house',
      defaults: {
        jingle: { $when: 'beat.audio', enabled: true, track: { name: 'beat', url: '{{ beat.audio }}' } },
      },
    },
  };
  const descriptor = shell({
    scopes,
    musicEnabled: '{{ evidence.jingle.enabled }}',
    music: '{{ evidence.jingle.track }}',
  });

  it('takes the value of that path once the layers merged, and drops with its gate', () => {
    expect(expanded(descriptor, {}).global).not.toHaveProperty('music');
    expect(expanded(descriptor, {}).global).not.toHaveProperty('musicEnabled');

    const out = expanded(descriptor, { beat: { audio: 'brand/jingle.m4a' } }).global as Bag;

    expect(out.musicEnabled).toBe(true);
    expect(out.music).toEqual({ name: 'beat', url: 'brand/jingle.m4a' });
  });

  it('leaves a placeholder the content wrote as written', () => {
    const out = expanded(descriptor, { beat: { audio: 'a.m4a' }, jingle: { track: { url: '{{ beat.audio }}' } } });

    expect(((out.global as Bag).music as Bag).url).toBe('{{ beat.audio }}');
  });
});

describe('scope values keep the guards of the field pass', () => {
  // A partial that does not escape: its markup, a raw filter value, drawn text, a duration and a gated layer.
  const plain: Bag = {
    id: 'card',
    variables: { headline: 'DEFAULT', size: 24, seconds: 2, shown: true },
    sections: [
      {
        name: 'card',
        type: 'color_background',
        options: { duration: '{{ seconds }}', backgroundColor: '#000000' },
        filters: [{ type: 'drawtext', values: { fontsize: '{{ size }}', text: '{{ headline }}' } }],
        inputs: [
          { name: 'copy', type: 'html', width: 400, height: 100, html: '<p>{{ headline }}</p>' },
          { $when: 'shown', name: 'extra', type: 'html', width: 10, height: 10, html: '<i>x</i>' },
        ],
      },
    ],
  };
  const through = (variables: Bag): Bag => template(variables, SCOPED, plain);
  const filterValues = (descriptor: Bag): Bag => (section(descriptor).filters as Bag[])[0].values as Bag;

  it('escapes markup a scope value brings into the html of a partial that does not escape', () => {
    const out = expanded(through({ headline: '{{ evidence.headline }}' }), { headline: '<b>x</b> & y' });

    expect(layers(out)[0].html).toBe('<p>&lt;b&gt;x&lt;/b&gt; &amp; y</p>');
    expect(filterValues(out).text).toBe('<b>x</b> & y');
  });

  it('refuses filtergraph separators a scope value brings into a raw filter value', () => {
    const descriptor = through({ size: '{{ evidence.size }}' });

    expect(filterValues(expanded(descriptor, { size: 32 })).fontsize).toBe(32);

    for (const hostile of ['24,drawbox', '24;[x]', "24':x=1", '24:enable=0']) {
      const error = refusal(descriptor, { size: hostile });

      expect(error.code, hostile).toBe('scope_unsafe_value');
      expect(error.path).toBe('sections[0].filters[0].values.fontsize');
    }
  });

  it('refuses a value that carries a placeholder, in a partial that does not escape too', () => {
    const error = refusal(through({ headline: '{{ evidence.headline }}' }), { headline: 'see {{ project.secret }}' });

    expect(error.code).toBe('scope_placeholder_in_value');
  });

  it('still hands a number, a switch and a missing value to a partial that does not escape', () => {
    const descriptor = through({
      seconds: '{{ evidence.seconds }}',
      shown: '{{ evidence.shown }}',
      size: '{{ evidence.size }}',
    });
    const out = expanded(descriptor, { shown: false });

    expect((section(out).options as Bag).duration).toBe(3);
    expect(layers(out)).toHaveLength(1);
    expect(filterValues(out).fontsize).toBe(24);
  });

  // html escaping is not filter safety: the same sink in a partial that escapes its values.
  const escaping: Bag = { ...plain, escape: true };
  const HOSTILE = ['24,drawbox=c=red', '24;[x]', '24[a]', "red':x=1", String.raw`24\,x`, '24:enable=0', 'a=b'];

  it('refuses separators a scope value brings into a raw filter value of a partial that escapes', () => {
    const descriptor = template({ size: '{{ evidence.size }}' }, SCOPED, escaping);

    expect(filterValues(expanded(descriptor, { size: 32 })).fontsize).toBe(32);
    expect(filterValues(expanded(descriptor, { size: '32' })).fontsize).toBe('32');

    for (const hostile of HOSTILE) {
      const error = refusal(descriptor, { size: hostile });

      expect(error.code, hostile).toBe('partial_variable_unsafe');
      expect(error.message, hostile).toContain('"size"');
      expect(error.message, hostile).toContain('raw filter value');
    }
  });

  it('refuses them from a declared field and from the ref itself too, and keeps drawn text as given', () => {
    const fields = { size: { type: 'text' }, title: { type: 'text' } };
    const fromField = template({ size: '{{ size }}', headline: '{{ title }}' }, { fields }, escaping);

    for (const hostile of HOSTILE) {
      expect(refusal(fromField, { size: hostile, title: 'x' }).code, hostile).toBe('partial_variable_unsafe');
      expect(refusal(template({ size: hostile }, {}, escaping)).code, hostile).toBe('partial_variable_unsafe');
    }

    const drawn = expanded(fromField, { size: '40', title: "It's 100%, [ok]: a=b" });

    expect(filterValues(drawn)).toEqual({ fontsize: '40', text: "It's 100%, [ok]: a=b" });
  });

  it('refuses them inside a list or an object the ref hands to a raw filter value', () => {
    const partial = structuredClone(escaping);

    ((partial.sections as Bag[])[0].filters as Bag[])[0].values = '{{ values }}';

    const descriptor = template({ values: '{{ evidence.values }}' }, SCOPED, {
      ...partial,
      variables: { ...(plain.variables as Bag), values: {} },
    });

    expect(refusal(descriptor, { values: { fontsize: '24,drawbox' } }).code).toBe('partial_variable_unsafe');
    expect(filterValues(expanded(descriptor, { values: { fontsize: 24, text: 'a, b' } }))).toEqual({
      fontsize: 24,
      text: 'a, b',
    });
  });

  const authored = (extra: Bag): Bag => ({
    global: { orientation: 'landscape', ...SCOPED },
    sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' }, ...extra }],
  });
  const html = (markup: string): Bag => ({
    inputs: [{ name: 'copy', type: 'html', width: 10, height: 10, html: markup }],
  });

  it('escapes a scope value written into authored html, whole or inside text', () => {
    const values = { headline: '</p><script>x</script>' };
    const escaped = '&lt;/p&gt;&lt;script&gt;x&lt;/script&gt;';

    expect(layers(expanded(authored(html('<p>{{ evidence.headline }}</p>')), values))[0].html).toBe(
      `<p>${escaped}</p>`
    );
    expect(layers(expanded(authored(html('{{ evidence.headline }}')), values))[0].html).toBe(escaped);
  });

  it('refuses separators in an authored raw filter value, whole, inside text or inside a placed object', () => {
    const filter = (values: unknown): Bag => authored({ filters: [{ type: 'drawtext', values }] });
    const hostile = { size: '24,drawbox=c=red', values: { fontsize: "1':x=2" } };

    expect(refusal(filter({ fontsize: '{{ evidence.size }}' }), hostile).code).toBe('scope_unsafe_value');
    expect(refusal(filter({ fontsize: 'x{{ evidence.size }}' }), hostile).code).toBe('scope_unsafe_value');
    expect(refusal(filter('{{ evidence.values }}'), hostile)).toMatchObject({
      code: 'scope_unsafe_value',
      path: 'sections[0].filters[0].values.fontsize',
    });
    expect(filterValues(expanded(filter({ text: '{{ evidence.size }}' }), hostile)).text).toBe('24,drawbox=c=red');
  });

  it('refuses a placeholder carried by a value written outside a partial ref', () => {
    const descriptor = authored({
      options: { duration: 1, backgroundColor: '#000000', title: '{{ evidence.headline }}' },
    });

    expect(refusal(descriptor, { headline: '{{ project.brand.logo }}' }).code).toBe('scope_placeholder_in_value');
    expect(refusal(descriptor, { headline: { deep: ['{{ evidence.fps }}'] } }).code).toBe('scope_placeholder_in_value');
    expect(refusal(descriptor, {}, { house: { headline: 'a {{ project.x }}' } }).code).toBe(
      'scope_placeholder_in_value'
    );
  });
});

describe('the same pre-fill on every path', () => {
  const descriptor = template(
    { headline: '{{ evidence.headline }}', seconds: '{{ evidence.seconds }}' },
    { ...SCOPED, fps: '{{ evidence.fps }}' }
  );
  const project = { house: { seconds: 4 } };
  const values = { headline: 'Hello' };

  it('validates and resolves the descriptor a build compiles', () => {
    const validated = new BaseTemplateValidator().validateTemplate(descriptor, { fields: values, project });
    const resolved = resolveTemplate(descriptor, values, { project });

    expect(validated.errors ?? []).toEqual([]);
    expect(resolved.errors).toEqual([]);
    expect(((resolved.descriptor as Bag).sections as Bag[])[0].options).toMatchObject({ duration: 4 });
    expect(((validated.data as unknown as Bag).sections as Bag[])[0].options).toMatchObject({ duration: 4 });
  });

  it('reports a hostile value at validation instead of rendering without the section', () => {
    const hostile = template({ ink: '{{ evidence.ink }}' }, SCOPED);
    const result = new BaseTemplateValidator().validateTemplate(hostile, { fields: { ink: 'a;b' } });

    expect(result.success).toBe(false);
    expect(result.errors?.[0].code).toBe('partial_variable_unsafe');
  });
});

// A typed switch of the house style picks one of the template's own looks: a gate compares a value (`style=player`)
// or negates (`!style=player`), `$first` keeps the first case whose gate opens, and the chosen look may write
// a value of the scope inside a longer string (a colour into its css), checked like any content when the project or
// the content set it.
describe('scope defaults that choose a look', () => {
  const footer = (html: string, css = '.b { width: 10px }') => ({ html, css, height: 20 });
  const scopes = {
    evidence: {
      project: 'house',
      defaults: {
        poster: {
          style: 'bar',
          ink: '#111111',
          font: 'Rubik',
          family: '{{ project.family }}',
          footer: {
            $first: [
              { $when: '!poster.style=player', ...footer('<p>bar {{ poster.name }}</p>') },
              {
                $when: 'poster.style=player',
                ...footer(
                  '<p>player</p>{{ parts.mark }}',
                  '.t { color: {{ poster.ink }}; font: 400 13px {{ poster.font }} } .u { x: {{ poster.missing }} } .f { font-family: {{ poster.family }} }'
                ),
              },
            ],
          },
        },
        parts: { mark: '<i class="m">{{ poster.ink }}</i>' },
      },
    },
  };
  const descriptor = {
    global: { orientation: 'landscape', scopes, poster: { footer: '{{ evidence.poster.footer }}' } },
    sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
  };
  const posterOf = (values: Bag = {}, project: Bag = {}): Bag =>
    ((expanded(descriptor, values, project).global as Bag).poster as Bag).footer as Bag;

  it('keeps the first case whose gate opens, comparing a value or negating it', () => {
    expect(posterOf().html).toBe('<p>bar {{ poster.name }}</p>');
    expect(posterOf({ poster: { style: 'player' } }).html).toContain('<p>player</p>');
    expect(posterOf({ poster: { style: 'player' } })).not.toHaveProperty('$when');
  });

  it('writes a value of the scope into a longer string of the chosen look, its own fragments included', () => {
    const player = posterOf({ poster: { style: 'player' } });

    expect(player.css).toBe(
      '.t { color: #111111; font: 400 13px Rubik } .u { x: {{ poster.missing }} } .f { font-family: {{ poster.family }} }'
    );
    expect(player.html).toBe('<p>player</p><i class="m">#111111</i>');
    expect(
      posterOf({ poster: { style: 'player' } }, { house: { poster: { ink: '$color.accent2', font: 'Roboto Mono' } } })
        .css
    ).toBe(
      '.t { color: $color.accent2; font: 400 13px Roboto Mono } .u { x: {{ poster.missing }} } .f { font-family: {{ poster.family }} }'
    );
  });

  it('refuses css syntax the project or the content set with a finding where it lands, never an empty string', () => {
    for (const [values, project] of [
      [{ poster: { style: 'player', ink: 'red } .x { color: blue' } }, {}],
      [{ poster: { style: 'player' } }, { house: { poster: { font: 'url(secret.png)' } } }],
      [{ poster: { style: 'player' } }, { family: 'Inter } * { color: red' }],
    ] as const) {
      const error = refusal(descriptor, values, project);

      expect(error.code).toBe('scope_unsafe_value');
      expect(error.path).toBe('global.poster.footer.css');
    }
  });

  it('writes a family with spaces and a plus where css takes it', () => {
    expect(posterOf({ poster: { style: 'player', font: 'M+ 1c' } }).css).toContain('font: 400 13px M+ 1c }');
  });

  it('escapes a value the project or the content set where it lands in markup', () => {
    expect(posterOf({ poster: { style: 'player', ink: 'red&blue' } }).html).toBe(
      '<p>player</p><i class="m">red&amp;blue</i>'
    );
  });
});

// R39: the cases and gates of a scope, and the placeholders a template string interpolates, are template text.
// Content and the project file only give values, and a value interpolated into a template string meets the guard
// of the sink it lands in, as a direct write does.
describe('scope defaults: content never supplies a case, a gate or an unguarded piece of template text', () => {
  const scoped = (defaults: Bag, global: Bag = {}, sections?: Bag[]): Bag => ({
    global: { orientation: 'landscape', scopes: { fx: { project: 'house', defaults } }, ...global },
    sections: sections ?? [
      { name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } },
    ],
  });
  const hostile = { html: '<img src="x.png"><b>raw</b>', css: '.q { background: url(x.png) }', height: 20 };
  const posterScope = scoped(
    { footer: { html: '<p>t</p>', css: '.p { color: red }', height: 20 } },
    {
      poster: { footer: '{{ fx.footer }}' },
    }
  );

  it('refuses $first and $when in the render values and in the project block, naming the path', () => {
    for (const [values, project] of [
      [{ footer: { $first: [hostile] } }, {}],
      [{}, { house: { footer: { $first: [hostile] } } }],
      [{ footer: { $when: 'footer', ...hostile } }, {}],
    ] as const) {
      const error = refusal(posterScope, values, project);

      expect(error.code).toBe('content_structure');
      expect(error.path).toMatch(/footer\.\$(first|when)$/);
    }
  });

  it('refuses a filtergraph separator interpolated into a raw filter value', () => {
    const filter = scoped({ h: '0', expr: 'h={{ h }}' }, {}, [
      {
        name: 'a',
        type: 'color_background',
        options: { duration: 1, backgroundColor: '#000000' },
        filters: [{ type: 'hue', value: '{{ fx.expr }}' }],
      },
    ]);
    const error = refusal(filter, { h: '0,negate' });

    expect(error.code).toBe('scope_unsafe_value');
    expect(error.path).toBe('sections[0].filters[0].value');
    expect(((section(expanded(filter, { h: '0.5' })).filters as Bag[])[0] as Bag).value).toBe('h=0.5');
  });

  it('refuses url( interpolated into css, from the render values and from the project block', () => {
    const css = scoped(
      { bg: '#ffffff', footer: { html: '<div class="b">x</div>', css: '.b { background: {{ bg }} }', height: 20 } },
      {
        poster: { footer: '{{ fx.footer }}' },
      }
    );

    expect(refusal(css, { bg: 'url(secret.png)' }).code).toBe('scope_unsafe_value');
    expect(refusal(css, {}, { house: { bg: 'url(secret.png)' } }).code).toBe('scope_unsafe_value');
  });
});

// Fix round 2 of R39: a whole-string self-reference to a content value, and a scope string that writes a content
// value on its way through a partial ref, meet the guard of the sink they land in too.
describe('scope self-references and partial refs: content meets the guard of its final sink', () => {
  const bgSection = { name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } };
  const scoped = (defaults: Bag, global: Bag = {}, sections: Bag[] = [bgSection]): Bag => ({
    global: { orientation: 'landscape', scopes: { fx: { project: 'house', defaults } }, ...global },
    sections,
  });
  const onPoster = { poster: { footer: '{{ fx.footer }}' } };

  it('guards a gated self-reference to a content value in css, a filter value and html', () => {
    const css = scoped(
      { bg: '#fff', footer: { $when: 'bg', html: '<p>x</p>', css: '{{ bg }}', height: 20 } },
      onPoster
    );
    const filter = scoped({ v: 'h=0', f: { $when: 'v', type: 'hue', value: '{{ v }}' } }, {}, [
      { ...bgSection, filters: ['{{ fx.f }}'] },
    ]);
    const html = scoped(
      { t: 'x', footer: { $when: 't', html: '{{ t }}', css: '.p { color: red }', height: 20 } },
      onPoster
    );

    expect(refusal(css, { bg: '.p { background: url(x.png) }' })).toMatchObject({
      code: 'scope_unsafe_value',
      path: 'global.poster.footer.css',
    });
    expect(refusal(css, {}, { house: { bg: '.p { background: url(x.png) }' } }).code).toBe('scope_unsafe_value');
    expect(refusal(filter, { v: 'h=0,negate' })).toMatchObject({
      code: 'scope_unsafe_value',
      path: 'sections[0].filters[0].value',
    });
    expect(((expanded(html, { t: '<img src="x.png">' }).global as Bag).poster as Bag).footer).toMatchObject({
      html: '&lt;img src=&quot;x.png&quot;&gt;',
    });
    expect((((expanded(filter, { v: '0.5' }).sections as Bag[])[0].filters as Bag[])[0] as Bag).value).toBe('0.5');
  });

  const card = (escape: boolean): Bag => ({
    id: 'card',
    escape,
    variables: { style: '.h { color: #000000 }', label: 'x', fx: 'h=0' },
    sections: [
      {
        name: 'card',
        type: 'color_background',
        options: { duration: 1, backgroundColor: '#000000' },
        filters: [{ type: 'hue', value: '{{ fx }}' }],
        inputs: [
          {
            name: 'copy',
            type: 'html',
            width: 400,
            height: 100,
            html: '<p class="h">{{ label }}</p>',
            css: '{{ style }}',
          },
        ],
      },
    ],
  });
  const throughRef = (escape: boolean): Bag => ({
    global: {
      orientation: 'landscape',
      scopes: {
        s: {
          project: 'house',
          defaults: {
            c: '#111111',
            h: '0',
            t: 'ok',
            style: '.h { color: {{ c }} }',
            label: 'Hi {{ t }}',
            fx: 'h={{ h }}',
          },
        },
      },
    },
    partials: [card(escape)],
    sections: [
      { type: 'partial', ref: 'card', variables: { style: '{{ s.style }}', label: '{{ s.label }}', fx: '{{ s.fx }}' } },
    ],
  });

  it('writes a scope string with content values through a partial ref, each value guarded where it lands', () => {
    const out = section(expanded(throughRef(false), { c: '#abcdef', t: 'Tom & co', h: '0.5' }));
    const copy = (out.inputs as Bag[])[0];

    expect(copy.css).toBe('.h { color: #abcdef }');
    expect(copy.html).toBe('<p class="h">Hi Tom &amp; co</p>');
    expect(((out.filters as Bag[])[0] as Bag).value).toBe('h=0.5');
    expect(refusal(throughRef(false), { c: 'red } * { background: url(a.png)' })).toMatchObject({
      code: 'scope_unsafe_value',
      path: 'sections[0].inputs[0].css',
    });
    expect(refusal(throughRef(false), {}, { house: { c: 'url(a.png)' } }).code).toBe('scope_unsafe_value');
    expect(refusal(throughRef(false), { h: '0,negate' })).toMatchObject({
      code: 'scope_unsafe_value',
      path: 'sections[0].filters[0].value',
    });
    expect(((section(expanded(throughRef(false), { t: '<img src="a.png">' })).inputs as Bag[])[0] as Bag).html).toBe(
      '<p class="h">Hi &lt;img src=&quot;a.png&quot;&gt;</p>'
    );
  });

  it('refuses such a string on its way into a partial that escapes its values, with a dedicated error', () => {
    const error = refusal(throughRef(true), { c: '#abcdef' });

    expect(error.code).toBe('prefill_scope_text_in_escaping_ref');
    expect(error.path).toBe('sections[0].variables.style');
    expect(error.message).toContain('{{ s.style }}');
  });

  it('escapes the braces of a later-pass placeholder that content writes into markup', () => {
    const html = scoped(
      { name: 'n', footer: { html: '<p>{{ name }}</p>', css: '.p { color: red }', height: 20 } },
      onPoster
    );
    const footer = ((expanded(html, { name: '{{ poster.name }}' }).global as Bag).poster as Bag).footer as Bag;

    expect(footer.html).toBe('<p>&#123;&#123; poster.name &#125;&#125;</p>');
  });
});

describe('scope gates in content: only what reaches a scope is read', () => {
  it('leaves a $when key in an unrelated project block alone', () => {
    const descriptor = {
      global: { orientation: 'landscape', scopes: { fx: { project: 'house', defaults: { bg: '#ffffff' } } } },
      sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '{{ fx.bg }}' } }],
    };

    expect(section(expanded(descriptor, {}, { other: { $when: 'x' } })).options).toMatchObject({
      backgroundColor: '#ffffff',
    });
  });
});

// P3c review m1: a self-reference to an object declared later, or one inside a list, is resolved like any other: it
// never reaches its sink as a literal placeholder of the scope.
describe('scope self-references declared out of order or inside lists', () => {
  const bgSection = { name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } };
  const scoped = (defaults: Bag, global: Bag = {}, sections: Bag[] = [bgSection]): Bag => ({
    global: { orientation: 'landscape', scopes: { fx: { project: 'house', defaults } }, ...global },
    sections,
  });
  const onPoster = { poster: { footer: '{{ fx.footer }}' } };
  const bad = '.p { background: url(x.png) }';

  it('follows a chain whose first link is declared before the object it reads', () => {
    const chain = scoped(
      {
        c: '#fff',
        footer: { $when: 'b', html: '<p>x</p>', css: '{{ b.v }}', height: 20 },
        b: { $when: 'c', v: '{{ c }}' },
      },
      onPoster
    );
    const footer = ((expanded(chain, { c: '#123456' }).global as Bag).poster as Bag).footer as Bag;

    expect(footer.css).toBe('#123456');
    expect(refusal(chain, { c: bad })).toMatchObject({ code: 'scope_unsafe_value', path: 'global.poster.footer.css' });
  });

  it('fills a self-reference inside a list, under the guard of its sink', () => {
    const filters = scoped({ v: 'h=0', fl: { $when: 'v', items: [{ type: 'hue', value: '{{ v }}' }] } }, {}, [
      { ...bgSection, filters: '{{ fx.fl.items }}' },
    ]);

    expect((((expanded(filters, { v: '0.5' }).sections as Bag[])[0].filters as Bag[])[0] as Bag).value).toBe('0.5');
    expect(refusal(filters, { v: 'h=0,negate' })).toMatchObject({
      code: 'scope_unsafe_value',
      path: 'sections[0].filters[0].value',
    });
  });

  it('reports a self-reference that names itself in a loop instead of writing its placeholder', () => {
    const loop = scoped(
      {
        a: { $when: 'b', v: '{{ b.v }}' },
        b: { $when: 'a', v: '{{ a.v }}' },
        footer: { $when: 'a', html: '<p>x</p>', css: '{{ a.v }}', height: 20 },
      },
      onPoster
    );
    expect(refusal(loop, {})).toMatchObject({ code: 'scope_reference_loop', path: 'global.scopes.fx.defaults.a.v' });
  });
});

// P3d review I1: scope defaults whose self-references each name the level below twice double at every level. The fill
// is charged to the request budget, so it is refused before it grows, never an out-of-memory crash.
describe('scope self-references under the expansion budget', () => {
  const doubling = (levels: number): Bag => {
    const defaults: Bag = { c: true, l0: { $when: 'c', v: 'x'.repeat(64) } };

    for (let i = 1; i <= levels; i++) defaults[`l${i}`] = { $when: 'c', a: `{{ l${i - 1} }}`, b: `{{ l${i - 1} }}` };

    return {
      global: { orientation: 'landscape', scopes: { fx: { project: 'house', defaults } } },
      sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
    };
  };

  it('refuses a fill that doubles at every level, quickly, with partial_expansion_too_large', () => {
    const started = performance.now();

    expect(refusal(doubling(40), {})).toMatchObject({ code: 'partial_expansion_too_large' });
    expect(performance.now() - started).toBeLessThan(10_000);
  });

  it('refuses template text that copies itself a thousand times per level before the string is built', () => {
    const defaults: Bag = { l0: 'x' };

    for (let i = 1; i <= 3; i++) defaults[`l${i}`] = `{{ l${i - 1} }}`.repeat(1000).replace(/^\{\{/, ' {{');

    const wide = {
      global: { orientation: 'landscape', scopes: { fx: { project: 'house', defaults } } },
      sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
    };
    const heap = process.memoryUsage().heapUsed;
    const started = performance.now();

    expect(refusal(wide, {})).toMatchObject({ code: 'partial_expansion_too_large' });
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(process.memoryUsage().heapUsed - heap).toBeLessThan(512 * 1024 * 1024);
  });

  it('still fills a few levels of the same shape', () => {
    expect(() => expanded(doubling(4), {})).not.toThrow();
  });
});

describe('scope gates read an empty text as absent, like partial gates', () => {
  it('closes a gate on a path whose value is the empty string', () => {
    const gated = {
      global: {
        orientation: 'landscape',
        scopes: { fx: { project: 'house', defaults: { url: 'a.png', mark: { $when: 'url', on: 1 } } } },
        watermark: { url: 'b.png', opacity: '{{ fx.mark.on }}' },
      },
      sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
    };

    expect(((expanded(gated, {}).global as Bag).watermark as Bag).opacity).toBe(1);
    expect(((expanded(gated, { url: '' }).global as Bag).watermark as Bag).opacity).toBeUndefined();
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EVIDENCE_MUSIC_TRACKS,
  EvidenceConfigSchema,
  ProjectFileSchema,
  TemplateValidator,
  contentJsonSchema,
  expandSectionsSafe,
  nodeGeometryWarnings,
  nodeLabelFit,
  projectFileJsonSchema,
  resolveTemplate,
} from 'ffmpeg-video-composer';
import { APP_TEMPLATES } from '../src';
import { MUSIC_LIBRARY } from '../src/music-library';
import { APP_PARTIALS } from '../src/partials';

// The `evidence` template: two shells (light, dark) over the evidence partials, filled from a content file and
// the `evidence` block of leclap.config.json. The shells live in their own folder (src/templates/evidence/),
// with their example files and JSON Schemas: they are rendered by the CLI (`leclap render evidence`), never
// listed or bundled by the apps.

type Bag = Record<string, any>;

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/templates/evidence');
const read = (file: string): Bag => JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
type ShellId = 'evidence' | 'evidence-dark' | 'evidence-house';

const TEMPLATE_DESCRIPTORS: Record<ShellId, Bag> = {
  evidence: read('evidence.json'),
  'evidence-dark': read('evidence-dark.json'),
  'evidence-house': read('evidence-house.json'),
};
const template = (id: ShellId = 'evidence'): Bag => ({
  ...TEMPLATE_DESCRIPTORS[id],
  partials: APP_PARTIALS,
});
const { $schema: _schema, _note, ...CONTENT } = read('evidence.content.example.json');

function expanded(values?: Bag, project?: Bag, id: ShellId = 'evidence'): Bag {
  const result = expandSectionsSafe(template(id), values, { project });

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  return result.data as Bag;
}

const refusal = (values: Bag, project?: Bag): Bag => {
  const result = expandSectionsSafe(template(), values, { project });

  if (result.ok) throw new Error('expected the expansion to be refused');

  return result.error;
};

const names = (descriptor: Bag): string[] => descriptor.sections.map((section: Bag) => section.name);
const section = (descriptor: Bag, name: string): Bag => descriptor.sections.find((entry: Bag) => entry.name === name);
const layer = (holder: Bag, name: string): Bag => holder.inputs.find((input: Bag) => input.name === name);
const with_ = (over: Bag): Bag => ({ ...CONTENT, ...over });
// The badge (or the chip) of the html pill above a pane, in the default placement; undefined when not drawn.
const pillCopy = (holder: Bag, pane: 0 | 1, part: 'b' | 'ch' = 'b'): string | undefined => {
  const pill = holder.inputs.find((input: Bag) => input.name === (pane === 0 ? 'before_pill' : 'after_pill')) as
    | Bag
    | undefined;
  const html: string = pill?.html ?? '';
  const found = new RegExp(`<span class="${part}[^"]*">([^<]*)</span>`).exec(html);

  return found?.[1];
};

function omit(value: Bag, paths: string[]): Bag {
  const copy = structuredClone(value);

  for (const dotted of paths) {
    const keys = dotted.split('.');
    const holder = keys.slice(0, -1).reduce<Bag | undefined>((at, key) => at?.[key], copy);

    delete holder?.[keys.at(-1) as string];
  }

  return copy;
}

describe('evidence template: the two shells', () => {
  it('the light and dark shells differ only in theme and meta', () => {
    // The player bar's rule follows the hairline of each theme.
    const differing = ['global.theme', 'meta', 'global.scopes.evidence.defaults.theme'];

    expect(omit(TEMPLATE_DESCRIPTORS.evidence, differing)).toEqual(
      omit(TEMPLATE_DESCRIPTORS['evidence-dark'], differing)
    );
    expect(TEMPLATE_DESCRIPTORS.evidence.global.theme.colors).toMatchObject({
      bg: '#ffffff',
      fg: '#121212',
      muted: '#454545',
      accent: '#8f0004',
      brand: '#155138',
      accent2: '#0970e6',
    });
    expect(TEMPLATE_DESCRIPTORS['evidence-dark'].global.theme.colors).toMatchObject({
      accent: '#f96f99',
      brand: '#9298fb',
    });
    expect(expanded(CONTENT).sections[1].layout.geometry.letterbox).toBe('#f7f7f7');
    expect(expanded(CONTENT, undefined, 'evidence-dark').sections[1].layout.geometry.letterbox).toBe('#0c0d11');
  });

  it('the house shell is the dark one with other scope defaults and the house comparison variant', () => {
    const differing = ['meta', 'global.scopes.evidence.defaults'];
    const house = structuredClone(TEMPLATE_DESCRIPTORS['evidence-house']);
    const viewportRefs = house.sections
      .flatMap((entry: Bag) => entry.sections ?? [entry])
      .filter((entry: Bag) => ['evidence-comparison', 'evidence-walkthrough'].includes(entry.ref));

    expect(viewportRefs).toHaveLength(2);

    for (const entry of viewportRefs) {
      expect(entry.variant).toBe('{{ item.orientation }}CapturesHouse');
      entry.variant = '{{ item.orientation }}Captures';
    }

    expect(omit(house, differing)).toEqual(omit(TEMPLATE_DESCRIPTORS['evidence-dark'], differing));
    expect(Object.keys(house.global.scopes.evidence.defaults).filter((key) => key !== 'summary')).toEqual(
      expect.arrayContaining(['cards', 'audio', 'labels', 'layout', 'text', 'header', 'poster'])
    );
  });

  it('stays out of the app catalog: it is rendered from a content file, not filled in the app', () => {
    expect(APP_TEMPLATES.map((entry) => entry.id).filter((id) => id.startsWith('evidence'))).toEqual([]);
    expect(fs.readdirSync(path.dirname(DIR)).filter((file) => file.startsWith('evidence'))).toEqual(['evidence']);
  });

  it('declares no hard-coded brand asset', () => {
    const text = JSON.stringify([TEMPLATE_DESCRIPTORS.evidence, TEMPLATE_DESCRIPTORS['evidence-dark']]).toLowerCase();

    for (const name of ['acme', 'tasknest', 'example-co']) expect(text).not.toContain(name);

    const bare = expanded(CONTENT);
    const branded = expanded(CONTENT, { name: 'Shop', brand: { logo: '/b/logo.png', icon: '/b/icon.png' } });

    expect(bare.global).not.toHaveProperty('watermark');
    expect(layer(section(bare, 'compare_desktop'), 'header_icon')).toBeUndefined();
    expect(branded.global.watermark).toEqual({
      url: '/b/logo.png',
      position: 'bottom-right',
      scale: 0.08,
      opacity: 0.9,
      margin: 24,
    });
    expect(layer(section(branded, 'compare_desktop'), 'header_icon').url).toBe('/b/icon.png');
    expect(layer(section(branded, 'compare_desktop'), 'header').html).toContain('<span class="p">Shop</span>');
  });
});

describe('evidence template: content', () => {
  it('validates on its own and with the example content', async () => {
    for (const id of ['evidence', 'evidence-dark'] as const) {
      expect(new TemplateValidator().validateTemplate(template(id)).errors ?? []).toEqual([]);

      const result = new TemplateValidator().validateTemplate(template(id), { fields: CONTENT });

      expect(result.errors ?? []).toEqual([]);
    }

    const fit = await nodeLabelFit(template(), { fields: CONTENT });
    const resolved = resolveTemplate(template(), CONTENT).descriptor as Parameters<typeof nodeGeometryWarnings>[0];
    const geometry = await nodeGeometryWarnings(resolved);

    expect(fit.errors).toEqual([]);
    expect(geometry.filter((warning) => warning.code === 'html_overflow')).toEqual([]);
  });

  it('expands one comparison per viewport, in order', () => {
    const out = expanded(CONTENT);

    expect(names(out)).toEqual(['evidence_intro', 'compare_desktop', 'compare_mobile', 'evidence_outro']);
    expect(out.global).toMatchObject({ fps: 30, transition: { type: 'fade', duration: 0.5 } });
    expect(section(out, 'compare_desktop').layout).toMatchObject({
      duration: 6,
      hold: { at: 2.4, for: 2.4 },
      panes: [{ source: 'raw/desktop-before.webm', trim: { from: 0 } }, { source: 'raw/desktop-after.webm' }],
    });
    expect([pillCopy(section(out, 'compare_desktop'), 0), pillCopy(section(out, 'compare_desktop'), 1)]).toEqual([
      'BEFORE',
      'AFTER',
    ]);
    expect(section(out, 'compare_desktop').layout.panes[0]).not.toHaveProperty('label');
    expect(section(out, 'compare_desktop').graphics.map((frame: Bag) => frame.frame)).toEqual([
      [820, 420, 300, 90],
      [820, 400, 320, 120],
    ]);
    expect(layer(section(out, 'evidence_intro'), 'card').html).toContain('ADD TO CART, VISIBLE');
    expect(layer(section(out, 'evidence_intro'), 'card').html).toContain('SHOP-482');
    expect(layer(section(out, 'evidence_outro'), 'card').html).toContain('SHOP-482');
    expect(JSON.stringify(out.sections)).not.toContain('TICKET-123');
  });

  it('lays a portrait viewport out with the portrait variant of the partial', () => {
    const out = expanded(CONTENT);

    expect(section(out, 'compare_desktop').layout.orientation).toBe('landscape');
    expect(section(out, 'compare_mobile').layout.orientation).toBe('portrait');
    expect(layer(section(out, 'compare_mobile'), 'header').options.position).toBe('76:8');

    // Tall captures keep the house icon too, left of the header column, as a landscape comparison does.
    const branded = expanded(CONTENT, { brand: { icon: '/b/icon.png' } });
    const icon = layer(section(branded, 'compare_mobile'), 'header_icon');
    const header = layer(section(branded, 'compare_mobile'), 'header');

    expect(layer(section(branded, 'compare_desktop'), 'header_icon').url).toBe('/b/icon.png');
    expect(icon).toMatchObject({ url: '/b/icon.png', options: { position: '32:12', scale: '32:-1' } });
    // The icon (32 px from x 32) ends left of the header, and the header keeps the text column's right edge.
    expect(Number(header.options.position.split(':')[0])).toBeGreaterThan(32 + 32);
    expect(Number(header.options.position.split(':')[0]) + header.width).toBe(32 + 280);
  });

  it('leaves out what a viewport does not give: no frame, no callout, no zoom', () => {
    const [desktop] = CONTENT.viewports;
    const sides = desktop.sides.map(({ highlight: _highlight, callout: _callout, ...side }: Bag) => side);
    const out = expanded(with_({ viewports: [{ ...desktop, sides }] }));
    const compare = section(out, 'compare_desktop');

    expect(compare.graphics).toEqual([]);
    expect(compare.inputs.map((input: Bag) => input.name)).toEqual([
      'header',
      'before_text',
      'after_text',
      'before_pill',
      'after_pill',
    ]);
    expect(compare.layout).not.toHaveProperty('focus');
    expect(compare.layout).not.toHaveProperty('slowmo');
    expect(compare.layout).not.toHaveProperty('spotlight');
  });

  it('takes a zoom, a slow passage and a spotlight from the viewport, and their look from the house', () => {
    const [desktop] = CONTENT.viewports;
    const viewport = {
      ...desktop,
      zoom: { x: 10, y: 20, w: 300, h: 200 },
      slowmo: { at: 1, span: 0.8 },
      spotlight: { x: 1, y: 2, w: 30, h: 40 },
    };
    const project = {
      evidence: { motion: { zoom: { ramp: 0.4 }, slowmo: { factor: 0.25 }, spotlight: { dim: 0.6 } } },
    };
    const layout = section(expanded(with_({ viewports: [viewport] }), project), 'compare_desktop').layout;

    expect(layout.focus).toEqual({ rect: [10, 20, 300, 200], ramp: 0.4 });
    expect(layout.slowmo).toEqual({ at: 1, span: 0.8, factor: 0.25 });
    expect(layout.spotlight).toEqual({ rect: [1, 2, 30, 40], dim: 0.6 });
    expect(
      section(expanded(with_({ viewports: [viewport], motion: { zoom: null } }), project), 'compare_desktop').layout
    ).not.toHaveProperty('focus');
  });

  it('omits the bumper by default and adds it with bumper on', () => {
    expect(names(expanded(CONTENT))).not.toContain('logo_bumper');
    expect(names(expanded(with_({ bumper: true }))).at(-1)).toBe('logo_bumper');
    expect(names(expanded(CONTENT, { evidence: { bumper: true } })).at(-1)).toBe('logo_bumper');
  });

  it('draws the player bar under the poster unless it is switched off', () => {
    expect(expanded(CONTENT).global.poster.footer.height).toBe(88);
    expect(expanded(with_({ poster: { bar: false } })).global.poster).toEqual({});
  });
});

describe('evidence template: three layers', () => {
  const house = {
    evidence: {
      fps: 25,
      transition: { duration: 0.3 },
      sides: { before: { badge: 'AVANT' }, after: { badge: 'APRÈS' } },
      highlight: { thickness: 6 },
      theme: { before: '#aa0000' },
      cards: { introDuration: 5 },
    },
  };

  it('the project evidence block overrides a template default', () => {
    const out = expanded(CONTENT, house);
    const compare = section(out, 'compare_desktop');

    expect(out.global).toMatchObject({ fps: 25, transition: { type: 'fade', duration: 0.3 } });
    expect([pillCopy(compare, 0), pillCopy(compare, 1)]).toEqual(['AVANT', 'APRÈS']);
    expect(compare.layout.panes[0].accent).toBe('#aa0000');
    expect(compare.graphics[0].thickness).toBe(6);
    expect(section(out, 'evidence_intro').options.duration).toBe(5);
  });

  it('the content overrides the project block, key by key', () => {
    const out = expanded(with_({ fps: 24, sides: { before: { badge: 'OLD' } }, highlight: { radius: 2 } }), house);
    const compare = section(out, 'compare_desktop');

    expect(out.global.fps).toBe(24);
    expect([pillCopy(compare, 0), pillCopy(compare, 1)]).toEqual(['OLD', 'APRÈS']);
    expect(compare.graphics[0]).toMatchObject({ thickness: 6, radius: 2 });
  });

  it('null in the content switches off the hold and what depends on it', () => {
    const held = section(expanded(CONTENT), 'compare_desktop');
    const off = section(expanded(with_({ motion: { hold: null } })), 'compare_desktop');

    expect(held.inputs.map((input: Bag) => input.name)).toContain('before_callout');
    expect(off.layout).not.toHaveProperty('hold');
    expect(off.cues).toEqual({});
    expect(off.graphics).toEqual([]);
    expect(off.inputs.map((input: Bag) => input.name)).toEqual([
      'header',
      'before_text',
      'after_text',
      'before_pill',
      'after_pill',
    ]);
  });

  it('switches a card, the header items, the badges and the callouts off with one key each', () => {
    const out = expanded(
      with_({
        cards: { intro: false },
        header: { ticket: false, viewport: false },
        labels: { badges: false },
        callout: { show: false },
        summary: null,
      })
    );
    const compare = section(out, 'compare_desktop');

    expect(names(out)).toEqual(['compare_desktop', 'compare_mobile', 'evidence_outro']);
    expect(layer(compare, 'header').html).toBe('<div class="h"></div>');
    expect(pillCopy(compare, 0)).toBeUndefined();
    expect(pillCopy(compare, 0, 'ch')).toBe('Merge base');
    expect(compare.inputs.map((input: Bag) => input.name)).not.toContain('before_callout');
  });

  it('reads every key of the evidence block somewhere', () => {
    const text = JSON.stringify(TEMPLATE_DESCRIPTORS.evidence);
    const read = (dotted: string): boolean =>
      text.includes(`{{ evidence.${dotted} }}`) ||
      text.includes(`"$when":"${dotted}"`) ||
      text.includes(`{{ ${dotted} }}`) ||
      text.includes(`{{ ${dotted}.`) ||
      text.includes(`"${dotted}=`) ||
      text.includes(`["${dotted}"`);
    const leaves = (schema: Bag, prefix: string[] = []): string[][] => {
      const object = schema.properties ? schema : (schema.anyOf ?? []).find((option: Bag) => option.properties);

      if (!object) return [prefix];

      return Object.entries(object.properties as Bag).flatMap(([key, child]) => leaves(child, [...prefix, key]));
    };
    const config = (projectFileJsonSchema().properties as Bag).evidence;
    // Read by the cross-key rules of the block, not by the template: the most characters of the outro subtitle.
    const ruleOnly = new Set(['outro.subtitleLength']);
    const unread = leaves(config)
      .filter((keys) => !ruleOnly.has(keys.join('.')))
      .filter((keys) => !keys.some((_, at) => read(keys.slice(0, at + 1).join('.'))))
      .map((keys) => keys.join('.'));

    expect(Object.keys(config.properties).sort()).toEqual(Object.keys(EvidenceConfigSchema.shape).sort());
    expect(unread).toEqual([]);
  });
});

describe('evidence template: a clear config', () => {
  const validate = (fields: Bag) => new TemplateValidator().validateTemplate(template(), { fields });

  it('fails an unknown key with its path, in the content and in the project file', () => {
    const [error] = validate(with_({ highlight: { thicknes: 6 } })).errors ?? [];
    const parsed = ProjectFileSchema.safeParse({ evidence: { highlight: { thicknes: 6 } } });

    expect(error).toMatchObject({ code: 'scope_unknown_key', path: 'evidence.highlight.thicknes' });
    expect(error.hint).toContain('thickness');
    expect(parsed.error?.issues[0].path).toEqual(['evidence', 'highlight']);
    expect(parsed.error?.issues[0].message).toContain('thicknes');
  });

  it('fails a value out of range and an unknown key of a viewport with their paths', () => {
    const [desktop] = CONTENT.viewports;

    expect(validate(with_({ motion: { hold: 99 } })).errors?.[0]).toMatchObject({
      code: 'scope_invalid_value',
      path: 'evidence.motion.hold',
    });
    expect(validate(with_({ viewports: [{ ...desktop, freze: { at: 1 } }] })).errors?.[0]).toMatchObject({
      code: 'field_unknown_key',
    });
  });

  it('points a per-viewport hold duration at motion.hold', () => {
    const [desktop] = CONTENT.viewports;
    const [error] = validate(with_({ viewports: [{ ...desktop, freeze: { at: 2, hold: 3 } }] })).errors ?? [];

    expect(error).toMatchObject({ code: 'field_unknown_key' });
    expect(error.message).toContain('viewports[0].freeze.hold');
    expect(error.message).toContain('motion.hold');
  });

  it('never executes a hostile value: refused, or drawn as text', () => {
    const [desktop] = CONTENT.viewports;
    const hostile = (pane: Bag): Bag =>
      with_({ viewports: [{ ...desktop, sides: [{ ...desktop.sides[0], pane }, desktop.sides[1]] }] });
    const drawn = section(
      expanded(hostile({ title: '</style><script>x</script>', desc: '{{ x }} url(' })),
      'compare_desktop'
    );

    expect(layer(drawn, 'before_text').html).toContain('&lt;/style&gt;&lt;script&gt;x&lt;/script&gt;');
    expect(layer(drawn, 'before_text').html).toContain('&#123;&#123; x &#125;&#125; url(');
    expect(refusal(with_({ theme: { ink: 'red } </style>' } })).code).toBe('partial_variable_unsafe');
    expect(refusal(with_({ theme: { displayFont: 'x; background: url(http://a)' } })).code).toBe(
      'partial_variable_unsafe'
    );
    expect(refusal(with_({ summary: 'see {{ project.brand.logo }}' })).code).toBe('prefill_placeholder_in_value');
    expect(validate(with_({ theme: { ink: 'url(http://a)' } })).success).toBe(false);
  });

  it('ships the JSON Schemas generated from what validates the files, and examples that reference them', () => {
    const fresh = (file: string, generated: unknown) =>
      expect(JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'))).toEqual(JSON.parse(JSON.stringify(generated)));
    const config = read('evidence.config.example.json');

    fresh('evidence.content.schema.json', contentJsonSchema(TEMPLATE_DESCRIPTORS.evidence));
    fresh('evidence.config.schema.json', projectFileJsonSchema());
    expect(read('evidence.content.example.json').$schema).toBe('./evidence.content.schema.json');
    expect(config.$schema).toBe('./evidence.config.schema.json');
    expect(ProjectFileSchema.safeParse(config).error?.issues ?? []).toEqual([]);
    expect(contentJsonSchema(TEMPLATE_DESCRIPTORS.evidence)).toMatchObject({
      required: ['ticket', 'viewports'],
      additionalProperties: false,
      properties: { ticket: { type: 'string', maxLength: 32 }, highlight: { type: 'object' } },
    });
  });
});

describe('evidence template: the logo beat volume', () => {
  const beat = (logoBeat: Bag = {}) => ({
    evidence: {
      cards: { logoBeat: { media: 'brand/logo.gif', audio: 'brand/jingle.m4a', ...logoBeat } },
    },
  });
  const musicVolume = (project: Bag, id: ShellId): number | undefined =>
    section(expanded(CONTENT, project, id), 'evidence_logo').options.musicVolume;

  it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
    '%s plays the beat sound at 0.25 of its level by default',
    (id) => {
      expect(musicVolume(beat(), id)).toBe(0.25);
    }
  );

  it('follows cards.logoBeat.volume', () => {
    expect(musicVolume(beat({ volume: 0.15 }), 'evidence')).toBe(0.15);
    expect(musicVolume(beat({ volume: 1 }), 'evidence-house')).toBe(1);
  });
});

describe('evidence template: the LeClap house look', () => {
  const LECLAP = { name: 'LeClap', brand: { icon: 'brand/icon.svg' } };
  const inputNames = (holder: Bag): string[] => holder.inputs.map((input: Bag) => input.name);
  const house = (values: Bag = CONTENT, project: Bag = LECLAP) => expanded(values, project, 'evidence-house');

  it('opens on kinetic cards: mark, wordmark, gradient headline on one line, glow, rules, sheen and a clap', () => {
    const intro = section(house(), 'evidence_intro');
    const [headline, ticket] = intro.kinetic;

    expect(inputNames(intro)).toEqual(['glow', 'card', 'card_mark', 'head', 'summary', 'before_field', 'after_field']);
    expect(layer(intro, 'card_mark').url).toBe('brand/icon.svg');
    expect(layer(intro, 'head').html).toContain('<span class="brand">LeClap</span>');
    expect(headline).toMatchObject({
      preset: 'cascade',
      font: 'oswald',
      maxLines: 1,
      fill: { gradient: { stops: ['#aeb2fb', '#ffa8bf', '#fff685'], angle: 90 } },
    });
    expect(ticket).toMatchObject({ preset: 'scramble', text: { en: CONTENT.ticket } });
    expect(intro.sfx).toEqual([{ id: 'clap', at: 'end - 1', volume: 0.2 }]);
    expect(intro.graphics.map((g: Bag) => g.type)).toEqual(['panel', 'panel', 'fx']);
    expect(intro.options.duration).toBe(4.4);
  });

  it('closes on the outro with the summary again and a typed signature', () => {
    const outro = section(house(), 'evidence_outro');

    expect(inputNames(outro)).toEqual(['glow', 'card', 'card_mark', 'head', 'summary', 'subtitle']);
    expect(layer(outro, 'summary').html).toContain(CONTENT.summary);
    expect(outro.kinetic.map((block: Bag) => block.preset)).toEqual(['rise', 'fade', 'typewriter']);
  });

  it('lays each pane out with a label row, the callout at its end, a hairline and the signature in the header', () => {
    const compare = section(house(), 'compare_desktop');
    const row = layer(compare, 'before_row');

    expect(compare.layout.panes[0]).not.toHaveProperty('label');
    expect(compare.layout.panes[0]).not.toHaveProperty('chip');
    expect(compare.layout.panes[0].radius).toBe(0);
    expect(compare.layout.geometry).toMatchObject({ border: 1, borderColor: '#323337' });
    // The tint pill, the default badge style of the evidence shells.
    expect(row.html).toContain(
      '<span class="b before"><i class="bf db"></i><i class="bo db"></i><i class="dot db"></i><span class="bt">BEFORE</span></span>'
    );
    expect(row.html).toContain('data-motion="callout"');
    expect(row.motion.callout.opacity.map((key: Bag) => key.t)).toEqual([
      'cue:hold + 0.15',
      '+0.2',
      'cue:hold-end - 0.2',
      'cue:hold-end',
    ]);
    expect(layer(compare, 'before_text').html).not.toContain('class="title"');
    expect(layer(compare, 'before_text').css).toContain('font: 300 20px Rubik');
    expect(layer(compare, 'header').html).toContain('<span class="s">Made with LeClap</span>');
    expect(layer(compare, 'header').html).not.toContain('desktop');
    expect(layer(compare, 'header').options.position).toBe('76:28');
    expect(inputNames(compare)).not.toContain('before_callout');
  });

  it('places the row and the description on the panes, wherever the layout keys move them', () => {
    const at = (project: Bag) => {
      const compare = section(house(CONTENT, project), 'compare_desktop');

      return ['before_row', 'after_row', 'before_text'].map((name) => {
        const found = layer(compare, name);

        return `${found.options.position} ${found.width}`;
      });
    };

    expect(at(LECLAP)).toEqual(['32:100 592', '656:100 592', '32:607 592']);
    expect(
      at({ ...LECLAP, evidence: { layout: { padding: 64, gap: 48, top: 200, bottom: 160, labelHeight: 40 } } })
    ).toEqual(['64:144 552', '664:144 552', '64:571 552']);
  });

  it('refuses a key the row ignores only when no viewport keeps the pane labels', () => {
    const [desktop] = CONTENT.viewports;
    const mobile = { ...desktop, name: 'mobile', orientation: 'portrait' };
    const codes = (id: ShellId, fields: Bag, evidence: Bag) =>
      (
        new TemplateValidator().validateTemplate(template(id), { fields, project: { ...LECLAP, evidence } }).errors ??
        []
      ).map((error) => error.code);

    expect(codes('evidence-house', with_({ viewports: [mobile] }), { text: { titleLines: 3 } })).toEqual([]);
    expect(
      codes('evidence-house', with_({ layout: { orientation: 'portrait' } }), { callout: { radius: 10 } })
    ).toEqual([]);
    expect(
      codes('evidence-dark', with_({ viewports: [desktop, mobile] }), {
        labels: { position: 'row' },
        text: { titleLines: 2 },
      })
    ).toEqual([]);
    expect(codes('evidence-house', with_({ viewports: [desktop] }), { callout: { radius: 10 } })).toEqual([
      'scope_ignored_key',
    ]);
  });

  it('keeps the pane labels for portrait captures, where no row fits', () => {
    const [desktop] = CONTENT.viewports;
    const compare = section(house(with_({ viewports: [{ ...desktop, orientation: 'portrait' }] })), 'compare_desktop');

    expect(pillCopy(compare, 0)).toBe('BEFORE');
    expect(inputNames(compare)).not.toContain('before_row');
  });

  it('lets a project switch any piece off, and the plain shells take the same knobs', () => {
    const plainCards = house(CONTENT, { ...LECLAP, evidence: { cards: { style: 'card' }, audio: { clap: null } } });

    expect(inputNames(section(plainCards, 'evidence_intro'))).toEqual(['glow', 'card']);
    expect(section(plainCards, 'evidence_intro').sfx).toEqual([]);

    const light = expanded(
      with_({ labels: { position: 'row' }, header: { signature: 'Shop' }, layout: { paneBorder: 2 } }),
      undefined,
      'evidence'
    );
    const compare = section(light, 'compare_desktop');

    expect(inputNames(compare)).toContain('after_row');
    expect(compare.layout.geometry.border).toBe(2);
    expect(layer(compare, 'header').html).toContain('<span class="s">Shop</span>');
  });

  it('validates with the example content, and refuses a headline wider than its one line', () => {
    const ok = new TemplateValidator().validateTemplate(template('evidence-house'), { fields: CONTENT });
    const long = new TemplateValidator().validateTemplate(template('evidence-house'), {
      fields: with_({ intro: { headline: 'MAKE ADD TO CART OBVIOUS ON EVERY PAGE' } }),
    });

    expect(ok.errors ?? []).toEqual([]);
    expect(long.success).toBe(false);
    expect(long.errors?.map((error) => error.code)).toContain('kinetic_too_many_lines');
  });

  it('draws hostile copy in the kinetic headline as text, never as a filter or a placeholder', () => {
    const intro = section(house(with_({ intro: { headline: "50% : 'OK' {{ X }}" } })), 'evidence_intro');

    expect(intro.kinetic[0].text).toEqual({ en: "50% : 'OK' {{ X }}" });
  });
});

describe('the lineage knobs: flat cards, a logo beat, a corner mark, a weight per role, the row badge and mark', () => {
  const inputNames = (holder: Bag): string[] => holder.inputs.map((input: Bag) => input.name);
  const LINEAGE: Bag = {
    cards: {
      style: 'flat',
      headlineWeight: 700,
      summaryWeight: 500,
      ticketWeight: 500,
      badgeWeight: 700,
      logoBeat: {
        media: 'brand/logo-intro.gif',
        until: 3.1,
        audio: 'brand/jingle.m4a',
        text: { image: 'brand/logo-text.png' },
        mark: { image: 'brand/mark.png', from: [226.74, 300.71], size: 119, to: [34, 34], scale: 0.47059 },
      },
    },
    watermark: null,
    cornerMark: { url: 'brand/mark.png', opacity: 0.9 },
    outro: { summary: true },
    labels: { position: 'row', weight: 700, badgeWidth: 114, gap: 15 },
    text: { titleWeight: 700, descGap: 12 },
    callout: { weight: 500, markSize: 14, markStroke: 3, top: 0 },
  };

  it('opens on the logo beat: the media until the lockup, then the wordmark fades and the mark moves, with its sound', () => {
    const out = expanded(CONTENT, { evidence: LINEAGE });
    const beat = section(out, 'evidence_logo');

    expect(names(out).slice(0, 2)).toEqual(['evidence_logo', 'evidence_intro']);
    expect(beat.options).toMatchObject({ duration: 4.2, musicVolume: 0.25 });
    expect(inputNames(beat)).toEqual(['logo', 'logo_text', 'logo_mark']);
    expect(layer(beat, 'logo').options).toMatchObject({ scale: '960:-2', duration: 3.1 });
    expect(layer(beat, 'logo_text').options.animate.opacity).toEqual([
      { t: 3.1, v: 1 },
      { t: '+0.3', v: 0 },
    ]);
    expect(layer(beat, 'logo_mark').options).toMatchObject({ position: '226.74:300.71', scale: '119:119' });
    expect(layer(beat, 'logo_mark').options.animate.scale.at(-1)).toMatchObject({ v: 0.47059, t: '+0.6' });
    expect(out.global).toMatchObject({
      musicEnabled: true,
      music: { name: 'logo-beat', url: 'brand/jingle.m4a' },
      audio: { musicVolume: 0, ducking: true },
    });
    expect(out.global).not.toHaveProperty('watermark');
  });

  it('draws the corner mark in every section after the beat', () => {
    const out = expanded(CONTENT, { evidence: LINEAGE });
    const mark = layer(section(out, 'compare_desktop'), 'corner_mark');

    expect(mark).toMatchObject({ url: 'brand/mark.png', options: { position: '32:32', scale: '56:-1', opacity: 0.9 } });
    expect(inputNames(section(out, 'evidence_intro'))).toContain('corner_mark');
    expect(inputNames(section(out, 'evidence_outro'))).toContain('corner_mark');
    expect(inputNames(section(out, 'evidence_logo'))).not.toContain('corner_mark');
  });

  it('lays the flat cards out: ticket, headline, rule, summary and stacked rows; the outro repeats the summary', () => {
    const out = expanded(CONTENT, { evidence: LINEAGE });
    const intro = section(out, 'evidence_intro');
    const outro = section(out, 'evidence_outro');

    expect(inputNames(intro)).toEqual(['corner_mark', 'kicker', 'headline', 'rule', 'summary', 'rows']);
    expect(layer(intro, 'headline').css).toContain('font: 700 54px');
    expect(layer(intro, 'summary').css).toContain('font: 500 22px');
    expect(layer(intro, 'kicker').css).toContain('.k { font: 500 20px');
    expect(layer(intro, 'rows').css).toContain('font: 700 24px');
    expect(layer(intro, 'rows').html).toContain('data-motion="b1"');
    expect(inputNames(outro)).toEqual(['corner_mark', 'kicker', 'headline', 'rule', 'summary', 'subtitle']);
    expect(layer(outro, 'subtitle').options.position).toBe('0:428');

    const noSummary = section(
      expanded(CONTENT, { evidence: { ...LINEAGE, outro: { summary: false } } }),
      'evidence_outro'
    );

    expect(inputNames(noSummary)).toEqual(['corner_mark', 'kicker', 'headline', 'rule', 'subtitle']);
    expect(layer(noSummary, 'subtitle').options.position).toBe('0:392');
  });

  it('gives the label row the badge width and weight, the title weight, the callout weight, mark and offset', () => {
    const compare = section(expanded(CONTENT, { evidence: LINEAGE }), 'compare_desktop');
    const row = layer(compare, 'before_row');

    expect(row.css).toContain('width: 114px');
    expect(row.css).toContain('font: 700 20px');
    expect(row.css).toContain('.t { margin-left: 16px; font: 700 24px');
    expect(row.css).toContain('margin-top: 0px; gap: 8px; font: 500 ');
    expect(row.css).toContain('.sq { width: 14px; height: 14px; border-width: 3px;');
    // The row sits 15 px above the pane (top 152, 36 px high), the description 12 px under it (444 px high).
    expect(row.options.position).toBe('32:101');
    expect(layer(compare, 'before_text').options.position).toBe('32:608');
  });

  it('leaves a shell without the knobs as it was: no beat, no corner mark, no music', () => {
    const out = expanded(CONTENT);

    expect(names(out)).not.toContain('evidence_logo');
    expect(out.global).not.toHaveProperty('music');
    expect(out.global).not.toHaveProperty('musicEnabled');
    expect(inputNames(section(out, 'compare_desktop'))).not.toContain('corner_mark');
  });
});

describe('the lineage-B knobs: document cards, the copy column, the ring, the header band and its meta line', () => {
  const inputNames = (holder: Bag): string[] => holder.inputs.map((input: Bag) => input.name);
  const LINEAGE_B: Bag = {
    cards: { style: 'document', headlineWeight: 700, summaryWeight: 500, ticketWeight: 500, badgeWeight: 700 },
    outro: { kind: 'REVIEW FOCUS', summary: true },
    labels: { position: 'column', size: 14, weight: 700 },
    layout: { ring: 2, paneRadius: 24, labelHeight: 32 },
    header: { band: true, meta: true },
    text: { titleSize: 28, titleWeight: 700, titleLeading: 36, descLeading: 28 },
    callout: { weight: 500, markSize: 12, markStroke: 6 },
    theme: { inkFaint: '#696969' },
  };
  const PROJECT_B: Bag = { name: 'ACME MONITORING', brand: { icon: '/b/icon.svg' }, evidence: LINEAGE_B };
  const [, mobile] = CONTENT.viewports;
  const SIZED = with_({ viewports: [CONTENT.viewports[0], { ...mobile, width: 393, height: 851 }] });

  it('opens on a document card: header band, hairline, ticket, headline, rule from the left, summary and rows', () => {
    const intro = section(expanded(CONTENT, PROJECT_B), 'evidence_intro');

    expect(inputNames(intro)).toEqual([
      'doc_icon',
      'doc_head',
      'doc_hairline',
      'kicker',
      'headline',
      'summary',
      'before_field',
      'after_field',
    ]);
    expect(layer(intro, 'doc_icon')).toMatchObject({ url: '/b/icon.svg', options: { position: '96:40' } });
    expect(layer(intro, 'doc_head').html).toContain('ACME MONITORING');
    expect(layer(intro, 'doc_head').html).toContain('EVIDENCE');
    expect(layer(intro, 'doc_hairline').options.position).toBe('96:104');
    expect(layer(intro, 'headline').css).toContain('font: 700 56px');
    expect(layer(intro, 'headline').options).toMatchObject({
      position: '96:272',
      motion: { type: 'rise', delay: 0.45 },
    });
    expect(layer(intro, 'summary').css).toContain('font: 500 24px');
    expect(layer(intro, 'before_field').css).toContain('font: 700 14px');
    expect(intro.graphics).toEqual([
      expect.objectContaining({ type: 'panel', x: 96, y: 360, width: 166, height: 4, from: 'left', at: 0.8 }),
    ]);
  });

  it('closes on a document card with the outro kind, the summary again and the subtitle after a square', () => {
    const outro = section(expanded(CONTENT, PROJECT_B), 'evidence_outro');

    expect(inputNames(outro)).toEqual([
      'doc_icon',
      'doc_head',
      'doc_hairline',
      'kicker',
      'headline',
      'summary',
      'focus',
    ]);
    expect(layer(outro, 'doc_head').html).toContain('REVIEW FOCUS');
    expect(layer(outro, 'focus').html).toContain('class="tick"');
    expect(layer(outro, 'focus').options.position).toBe('96:460');

    const plain = section(expanded(CONTENT, { evidence: { cards: { style: 'document' } } }), 'evidence_outro');

    expect(inputNames(plain)).toEqual(['doc_head', 'doc_hairline', 'kicker', 'headline', 'focus']);
    expect(layer(plain, 'doc_head').html).toContain('EVIDENCE');
    expect(layer(plain, 'focus').options.position).toBe('96:384');
  });

  it('takes the outro kind on the plain card too', () => {
    const out = expanded(CONTENT, { evidence: { outro: { kind: 'REVIEW FOCUS' } } });

    expect(layer(section(out, 'evidence_outro'), 'card').html).toContain('REVIEW FOCUS');
    expect(layer(section(out, 'evidence_intro'), 'card').html).toContain('EVIDENCE');
    expect(layer(section(out, 'evidence_intro'), 'card').html).not.toContain('REVIEW FOCUS');
  });

  it('puts the copy of a portrait pane in the column beside it: badge, title, description, callout and its square', () => {
    const out = expanded(CONTENT, PROJECT_B);
    const compare = section(out, 'compare_mobile');
    const before = layer(compare, 'before_column');
    const after = layer(compare, 'after_column');

    expect(inputNames(compare)).not.toContain('before_text');
    expect(inputNames(compare)).not.toContain('before_callout');
    expect(compare.layout.panes[0].label).toBeUndefined();
    expect(compare.layout.panes[1].chip).toBeUndefined();
    expect(before).toMatchObject({ width: 280, options: { position: '24:100' } });
    expect(after.options.position).toBe('976:100');
    expect(before.css).toContain('align-items: flex-end');
    expect(after.css).toContain('align-items: flex-start');
    expect(before.css).toContain('width: 96px; height: 32px');
    expect(before.css).toContain('font: 700 14px');
    expect(before.css).toContain('font: 700 28px');
    expect(before.html).toContain('Hidden under the copy');
    expect(before.html).toContain('The link sits below the fold on a phone.');
    expect(before.html).toContain('data-motion="callout"');
    expect(before.css).toContain('.sq { width: 12px; height: 12px; border-width: 6px');
    expect(before.motion.callout.opacity.at(-1)).toEqual({ t: 'cue:hold-end', v: 0 });
    // A landscape viewport has no column beside it: it keeps the pane labels.
    expect(pillCopy(section(out, 'compare_desktop'), 0)).toBe('BEFORE');
    expect(inputNames(section(out, 'compare_desktop'))).not.toContain('before_column');
  });

  it('draws a ring of the side colour around each pane, following the pane radius and the geometry', () => {
    const out = expanded(CONTENT, PROJECT_B);
    const ring = layer(section(out, 'compare_mobile'), 'pane_ring');

    expect(ring).toMatchObject({ width: 1280, height: 720, options: { position: '0:0' } });
    expect(ring.css).toContain('padding: 76px 32px 20px');
    expect(ring.css).toContain('gap: 32px');
    expect(ring.css).toContain('.p { border-radius: 24px }');
    expect(ring.css).toContain('.p { width: 288px; height: 624px }');
    expect(ring.css).toContain('box-shadow: 0 0 0 2px $color.accent');
    expect(ring.css).toContain('box-shadow: 0 0 0 2px $color.brand');
    expect(layer(section(out, 'compare_desktop'), 'pane_ring').css).toContain('flex-grow: 1');
    expect(inputNames(section(expanded(CONTENT), 'compare_mobile'))).not.toContain('pane_ring');
  });

  it('draws the header as a band: icon, product and ticket, the meta line at the right, a hairline under it', () => {
    const compare = section(expanded(SIZED, PROJECT_B), 'compare_mobile');
    const band = layer(compare, 'header_band');

    expect(inputNames(compare)).not.toContain('header');
    expect(inputNames(compare)).not.toContain('header_icon');
    expect(layer(compare, 'band_icon')).toMatchObject({ url: '/b/icon.svg', options: { position: '24:12' } });
    expect(band).toMatchObject({ width: 1280, height: 57, options: { position: '0:0' } });
    expect(band.html).toContain('ACME MONITORING');
    expect(band.html).toContain('SHOP-482');
    expect(band.html).toContain('mobile 393×851<span class="d">·</span>BEFORE / AFTER');
    expect(band.css).toContain('text-transform: uppercase');
    expect(band.css).toContain('border-bottom: 1px solid');
    expect(band.css).toContain('color: #696969');

    const unsized = layer(section(expanded(CONTENT, PROJECT_B), 'compare_mobile'), 'header_band');

    expect(unsized.html).toContain('mobile<span class="d">·</span>BEFORE / AFTER');
  });
});

describe('the theme colours reach the badges, the callouts and the player rule', () => {
  const themed = (theme: Bag, id: ShellId = 'evidence', extra: Bag = {}): Bag =>
    expanded(CONTENT, { evidence: { theme, ...extra } }, id);

  it.each<[ShellId, string, string]>([
    ['evidence', 'before_callout', 'color: #123456;'],
    ['evidence-dark', 'before_callout', 'color: #123456;'],
    ['evidence-house', 'before_row', 'color: #123456 }'],
  ])('draws the badge text and the text on an accent in theme.onAccent (%s)', (id, name, drawn) => {
    const compare = section(themed({ onAccent: '#123456' }, id), 'compare_desktop');

    expect(compare.layout.labels.color).toBe('#123456');
    expect(layer(compare, name).css).toContain(drawn);
  });

  it('fills the callouts with theme.before and theme.after', () => {
    const compare = section(themed({ before: '#aa0000', after: '#00aa00' }), 'compare_desktop');

    expect(layer(compare, 'before_callout').css).toContain('.before { background-color: #aa0000 }');
    expect(layer(compare, 'before_callout').css).toContain('.after { background-color: #00aa00 }');
  });

  it.each<ShellId>(['evidence', 'evidence-dark', 'evidence-house'])(
    'draws the rule of the player in theme.hairline (%s)',
    (id) => {
      const footer = themed({ hairline: '#abcdef' }, id, { poster: { style: 'player' } }).global.poster.footer;

      expect(footer.css).toContain('border-top: 1px solid #abcdef');
    }
  );
});

describe('the poster style: the plain bar or the player mock, one implementation in every shell', () => {
  const footerOf = (project?: Bag, id: ShellId = 'evidence'): Bag =>
    expanded(CONTENT, project, id).global.poster.footer;

  it('keeps the plain bar by default in the plain shells and draws the player in the house shell', () => {
    expect(footerOf().html).toContain('{{ poster.duration }}');
    expect(footerOf().html).not.toContain('DOWNLOAD MP4');
    expect(footerOf(undefined, 'evidence-dark').html).not.toContain('DOWNLOAD MP4');
    expect(footerOf(undefined, 'evidence-house').html).toContain('<div class="arrow">');
    expect(footerOf({ evidence: { poster: { style: 'bar' } } }, 'evidence-house').html).not.toContain('DOWNLOAD MP4');
  });

  it('draws the player from the theme tokens, its faces and colours typed in poster.player', () => {
    const player = footerOf({
      evidence: { poster: { style: 'player', player: { titleFont: 'Ubuntu', titleWeight: 700, metaGap: 6 } } },
    });

    expect(player.height).toBe(88);
    expect(player.html).toContain('DOWNLOAD MP4');
    expect(player.html).toContain('{{ poster.megabytes }} MB');
    expect(player.html).not.toContain('class="arrow"');
    expect(player.css).toContain('background-color: $color.bg; border-top: 1px solid #ebebeb');
    expect(player.css).toContain('linear-gradient(90deg, $color.accent2, $color.accent2)');
    expect(player.css).toContain('.title { font: 700 23px Ubuntu');
    expect(player.css).toContain('gap: 6px');
    expect(player.css).toContain('justify-content: center');
    expect(player.css).not.toContain('{{');
    expect(footerOf({ evidence: { poster: { style: 'player' } } }, 'evidence-dark').css).toContain(
      'border-top: 1px solid #323337'
    );
  });

  it('never takes markup from the project file: a footer there is refused', () => {
    expect(EvidenceConfigSchema.safeParse({ poster: { footer: { html: '<b>x</b>', height: 88 } } }).success).toBe(
      false
    );
  });
});

describe('the lineage-C knobs: slate cards, title slates, caption labels, a heading line, zoom and marks per pane', () => {
  const inputNames = (holder: Bag): string[] => holder.inputs.map((input: Bag) => input.name);
  const LINEAGE_C: Bag = {
    theme: { surface: '#fef9f3', ink: '#583e38', inkSubtle: '#665f59', accent: '#904233', hairline: '#bca59b' },
    intro: { kind: 'UI walkthrough' },
    outro: { signature: null, subtitleLength: 200 },
    cards: {
      style: 'slate',
      slates: true,
      mark: '/c/logo.png',
      wordmark: 'Task',
      wordmarkAccent: 'Nest',
      marker: '#f7bfad',
      footer: 'Recorded interface · local preview',
      tag: 'tasknest.example',
      headlineWeight: 700,
    },
    layout: { orientation: 'landscape', padding: 24, gap: 32, top: 136, bottom: 134, paneRadius: 0 },
    header: { icon: null, product: 'TaskNest · Before / after', ticket: false, viewport: false },
    labels: { position: 'caption', size: 30, weight: 700, chips: false },
    highlight: { follow: true, thickness: 3 },
    motion: {
      hold: 7.3,
      zoom: { target: 'highlight', scale: 1.9, ramp: 0.65, delay: 2, padding: 20, frame: 'pane' },
      spotlight: { target: 'highlight', follow: true, dim: 0.65, color: '#fef9f3' },
    },
  };
  const PROJECT_C: Bag = { name: 'TaskNest', evidence: LINEAGE_C };
  const [desktop, mobile] = CONTENT.viewports;
  const { orientation: _orientation, ...landscapeMobile } = mobile;
  const TITLED = with_({
    outro: { headline: 'Checks & scope', subtitle: 'A'.repeat(150) },
    viewports: [
      { ...desktop, title: 'From advice to a practical next step' },
      { ...landscapeMobile, title: 'Mobile · 375px', hold: 9.3 },
    ],
    header: { productSize: 28, productWeight: 700, productColor: '#904233', position: [24, 20] },
  });

  it('opens on a slate, puts a title slate before each comparison and closes on a slate', () => {
    const out = expanded(TITLED, PROJECT_C);

    expect(names(out)).toEqual([
      'evidence_intro',
      'compare_desktop_evidence_slate',
      'compare_desktop',
      'compare_mobile_evidence_slate',
      'compare_mobile',
      'evidence_outro',
    ]);

    const slate = section(out, 'compare_mobile_evidence_slate');

    expect(slate.options.duration).toBe(3);
    expect(inputNames(slate)).toEqual(['slate', 'slate_mark']);
    expect(layer(slate, 'slate').html).toContain('<p class="h">Mobile · 375px</p>');
    expect(layer(slate, 'slate').html).toContain('<span>Task</span><span class="wa">Nest</span>');
    expect(layer(slate, 'slate').html).toContain('<span class="kd">UI walkthrough</span>');
    expect(layer(slate, 'slate').html).toContain('<span class="tg">tasknest.example</span>');
    expect(layer(slate, 'slate').css).toContain('background-color: #f7bfad');
    expect(layer(slate, 'slate').css).toContain('border-top: 2px dashed #bca59b');
    expect(layer(slate, 'slate_mark')).toMatchObject({ url: '/c/logo.png', options: { position: '76:60' } });
    expect(layer(section(out, 'evidence_outro'), 'slate').html).toContain('A'.repeat(150));
  });

  it('labels the panes with plain captions, draws the heading line and no pane label or chip', () => {
    const cmp = section(expanded(TITLED, PROJECT_C), 'compare_desktop');

    // Anchored above the pane: x 24, y 136 - 16 (labels.gap) - 36 (layout.labelHeight).
    expect(layer(cmp, 'before_label')).toMatchObject({
      html: '<p class="cb">BEFORE</p>',
      options: { position: '24:84' },
    });
    expect(layer(cmp, 'after_text').html).toBe(
      '<div class="t"><p class="title">One obvious button</p><p class="desc">A primary button where the eye already is. It confirms in place.</p></div>'
    );
    // Anchored below the pane: x 24 + 600 + 32, y 136 + 450 + 11 (text.descGap).
    expect(layer(cmp, 'after_text').options.position).toBe('656:597');
    expect(cmp.layout.panes.map((pane: Bag) => pane.label)).toEqual([undefined, undefined]);
    expect(layer(cmp, 'header')).toMatchObject({ options: { position: '24:20' } });
    expect(layer(cmp, 'header').css).toContain('font: 700 28px');
    expect(layer(cmp, 'header').css).toContain('color: #904233');
  });

  it('zooms and lights each pane on its own highlight, after a delay, and draws the frame on the captures', () => {
    const [cmp, phone] = ['compare_desktop', 'compare_mobile'].map((name) =>
      section(expanded(TITLED, PROJECT_C), name)
    );
    const rects = [
      [820, 420, 300, 90],
      [820, 400, 320, 120],
    ];

    expect(cmp.layout.focus).toEqual({
      rects,
      ramp: 0.65,
      scale: 1.9,
      delay: 2,
      padding: 20,
      frame: 'pane',
    });
    expect(cmp.layout.spotlight).toEqual({ rects, dim: 0.65, color: '#fef9f3', follow: true });
    expect(cmp.layout.outline).toMatchObject({ rects, thickness: 3 });
    expect(cmp.graphics ?? []).toEqual([]);
    expect(cmp.layout.hold).toEqual({ at: 2.4, for: 7.3 });
    expect(phone.layout.hold).toEqual({ at: 2, for: 9.3 });
  });

  // The lineage-C look itself, pinned: a later kit change that moves it fails here, not only in the harness.
  it('expands the slate-lineage config to the same sections', () => {
    expect(expanded(TITLED, PROJECT_C).sections).toMatchSnapshot();
  });

  it('draws no description line when a pane gives none', () => {
    const [, after] = desktop.sides;
    const bare = with_({
      viewports: [{ ...desktop, sides: [desktop.sides[0], { ...after, pane: { title: 'Only a title' } }] }],
    });

    expect(layer(section(expanded(bare), 'compare_desktop'), 'after_text').html).toBe(
      '<div class="t"><p class="title">Only a title</p></div>'
    );
  });
});

// `labels.position` per orientation: a video with a desktop and a phone viewport draws the label row above the
// desktop panes and the copy column beside the phone panes. The layout follows the captures (no
// layout.orientation): a landscape layout lays the phone out in landscape panes, where no column can sit.
describe('the label position per orientation', () => {
  const BOTH: Bag = { labels: { position: { landscape: 'row', portrait: 'column' } } };
  const inputNames = (holder: Bag): string[] => holder.inputs.map((input: Bag) => input.name);
  const labelLayoutOf = (descriptor: Bag, name: string): string => {
    const names = inputNames(section(descriptor, name));

    if (names.includes('before_row')) return 'row';

    if (names.includes('before_column')) return 'column';

    return names.includes('before_pill') ? 'pane' : 'none';
  };

  it('draws the row on the desktop viewport and the column on the phone viewport of one video', () => {
    for (const id of ['evidence', 'evidence-dark', 'evidence-house'] as const) {
      const out = expanded(with_(BOTH), undefined, id);

      expect(labelLayoutOf(out, 'compare_desktop')).toBe('row');
      expect(labelLayoutOf(out, 'compare_mobile')).toBe('column');
    }
  });

  it('takes the per-orientation position from the house style as from the content', () => {
    const out = expanded(CONTENT, { evidence: BOTH });

    expect(labelLayoutOf(out, 'compare_desktop')).toBe('row');
    expect(labelLayoutOf(out, 'compare_mobile')).toBe('column');
  });

  it('keeps the pane labels for the orientation the object leaves out, and the scalar where it draws', () => {
    const landscapeOnly = expanded(with_({ labels: { position: { landscape: 'caption' } } }));
    const scalar = expanded(with_({ labels: { position: 'column' } }));

    expect(labelLayoutOf(landscapeOnly, 'compare_mobile')).toBe('pane');
    expect(labelLayoutOf(scalar, 'compare_desktop')).toBe('pane');
    expect(labelLayoutOf(scalar, 'compare_mobile')).toBe('column');
  });

  it('a phone under the column draws no chip, so a long chip no longer overflows', async () => {
    const chips: Bag = {
      sides: { before: { chip: 'Merge base (develop)' }, after: { chip: 'This branch (feature)' } },
    };
    const row = await nodeLabelFit(template(), {
      fields: with_({ ...chips, labels: { position: 'row' } }),
    });
    const fit = await nodeLabelFit(template(), { fields: with_({ ...chips, ...BOTH }) });

    // The phone keeps the html pane pill: its long chip wraps past the pill's line, measured as html copy.
    expect(row.errors.map((error) => error.code)).toContain('html_text_overflow');
    expect(fit.errors).toEqual([]);
  });
});

// `labels.columnSide`: the copy column of a portrait pane sits on the outer side of its phone (default) or at the
// right of it, each phone at the left of its half. The engine places the panes (geometry.columns) and the column
// beside each pane (an anchor), so both follow the padding and the gap.
describe('the copy column at the right of each phone', () => {
  const PHONE: Bag = { labels: { position: { landscape: 'row', portrait: 'column' } } };
  const right = (over: Bag = {}): Bag => ({ labels: { ...PHONE.labels, columnSide: 'right' }, ...over });
  const columns = (descriptor: Bag): Bag[] =>
    ['before_column', 'after_column'].map((name) => layer(section(descriptor, 'compare_mobile'), name));

  it('keeps the outer columns and the centred phones by default, and says so when asked', () => {
    for (const id of ['evidence', 'evidence-dark', 'evidence-house'] as const) {
      const base = expanded(with_(PHONE), undefined, id);

      expect(expanded(with_({ labels: { ...PHONE.labels, columnSide: 'outer' } }), undefined, id)).toEqual(base);
      expect(section(base, 'compare_mobile').layout.geometry).not.toHaveProperty('columns');
      expect(columns(base).map((column) => column.options.position)).toEqual(['24:100', '976:100']);
    }
  });

  it('puts each phone at the left of its half and its column at its right, text left-aligned', () => {
    for (const id of ['evidence', 'evidence-dark', 'evidence-house'] as const) {
      const out = expanded(with_(right()), undefined, id);
      const compare = section(out, 'compare_mobile');
      const [before, after] = columns(out);

      expect(compare.layout.geometry).toMatchObject({ columns: 'right', padding: 32, gap: 32 });
      expect(before).toMatchObject({ width: 272, options: { position: '352:100' } });
      expect(after).toMatchObject({ width: 272, options: { position: '976:100' } });
      expect(before.options).not.toHaveProperty('anchor');

      for (const column of [before, after]) {
        expect(column.css).toContain('.c { align-items: flex-start; text-align: left }');
        expect(column.css).not.toContain('align-items: flex-end');
      }

      expect(compare.layout.panes[0].label).toBeUndefined();
    }
  });

  it('moves the column with the padding and the gap', () => {
    const out = expanded(with_(right({ layout: { padding: 48, gap: 16 } })));
    const [before, after] = columns(out);

    // Phones at 48 and 48 + 616 = 664; 48 + 288 + 16 = 352 and 664 + 288 + 16 = 968.
    expect(before).toMatchObject({ width: 264, options: { position: '352:100' } });
    expect(after).toMatchObject({ width: 264, options: { position: '968:100' } });
  });

  it('leaves the landscape viewport and the pane-label phone alone', () => {
    const out = expanded(with_(right()));

    expect(section(out, 'compare_desktop').layout.geometry).not.toHaveProperty('columns');
    const panes = expanded(with_({ labels: { columnSide: 'right' } }));

    expect(section(panes, 'compare_mobile').layout.geometry).not.toHaveProperty('columns');
  });

  it.each([0, 32, 48, 64])('draws the ring around both phones at padding %i, where the engine puts them', (padding) => {
    const out = expanded(with_(right({ layout: { padding, ring: 2 } })));
    const compare = section(out, 'compare_mobile');
    const [before, after] = ['ring_before', 'ring_after'].map((name) => layer(compare, name));
    const second = padding + Math.round((1280 - padding) / 2);

    expect(compare.inputs.map((input: Bag) => input.name)).not.toContain('pane_ring');
    expect(before).toMatchObject({ width: 292, height: 628, options: { position: `${padding - 2}:74` } });
    expect(after).toMatchObject({ width: 292, height: 628, options: { position: `${second - 2}:74` } });
    expect(before.options).not.toHaveProperty('anchor');
  });

  it('keeps the one full-frame ring layer with the outer columns', () => {
    const compare = section(expanded(with_({ ...PHONE, layout: { ring: 2 } })), 'compare_mobile');

    expect(layer(compare, 'pane_ring').options.position).toBe('0:0');
    expect(compare.inputs.map((input: Bag) => input.name)).not.toContain('ring_before');
  });

  it('gives the column the engine height, down to the bottom of its pane', () => {
    const [before] = columns(expanded(with_(right())));

    expect(before).toMatchObject({ width: 272, height: 600, options: { position: '352:100' } });
  });
});

// `layout.portrait`: the layout keys a phone viewport reads instead of the top-level ones, and `layout.ringColor`.
// A top or bottom there sizes the phone pane to the room it leaves (the engine's `pane: "fit"`): 360 x 780 into a
// 546 px height is 252 px wide. A landscape viewport of the same video keeps the top-level values.
describe('the phone layout: layout.portrait and layout.ringColor', () => {
  const LABELS: Bag = { position: { landscape: 'row', portrait: 'column' }, columnSide: 'right' };
  const [desktop, phone] = CONTENT.viewports;
  const SIZED_PHONE = { ...phone, width: 360, height: 780 };
  const phoneLook = (layout: Bag, over: Bag = {}): Bag =>
    with_({ labels: LABELS, layout, viewports: [desktop, SIZED_PHONE], ...over });
  const geometry = (descriptor: Bag, name: string): Bag => section(descriptor, name).layout.geometry;
  // The one full-frame ring layer, or the ring of the first pane when the engine places the phones.
  const ringCss = (descriptor: Bag, name: string): string =>
    section(descriptor, name).inputs.find((input: Bag) => ['pane_ring', 'ring_before'].includes(input.name)).css;
  const rings = (descriptor: Bag, name: string): Bag[] =>
    ['ring_before', 'ring_after'].map((ring) => layer(section(descriptor, name), ring));

  it('lays the phone panes out with the portrait values and the desktop panes with the top-level ones', () => {
    const out = expanded(phoneLook({ top: 150, bottom: 110, portrait: { top: 120, bottom: 54 } }));
    const [before, after] = ['before_column', 'after_column'].map((name) =>
      layer(section(out, 'compare_mobile'), name)
    );

    expect(geometry(out, 'compare_mobile')).toMatchObject({ top: 120, bottom: 54, pane: 'fit', columns: 'right' });
    // Phones 252 x 546 at y 120, x 32 and 656; the columns at x 316 and 940, 308 wide, 24 px under the top of the pane
    // and down to its bottom.
    expect(before).toMatchObject({ width: 308, height: 522, options: { position: '316:144' } });
    expect(after).toMatchObject({ width: 308, options: { position: '940:144' } });
    expect(geometry(out, 'compare_desktop')).toMatchObject({ top: 150, bottom: 110 });
    expect(geometry(out, 'compare_desktop')).not.toHaveProperty('pane');
  });

  it('draws the ring around the 252 px phones where the engine puts them, in the portrait width', () => {
    const out = expanded(phoneLook({ ring: 2, portrait: { top: 120, bottom: 54, ring: 6 } }));
    const compare = section(out, 'compare_mobile');
    const [before, after] = rings(out, 'compare_mobile');

    expect(compare.inputs.map((input: Bag) => input.name)).not.toContain('pane_ring');
    expect(before).toMatchObject({ width: 264, height: 558, options: { position: '26:114' } });
    expect(after).toMatchObject({ width: 264, height: 558, options: { position: '650:114' } });
    expect(before.css).toContain('padding: 6px');
    expect(before.css).toContain('.rb { box-shadow: 0 0 0 6px $color.accent }');
    expect(ringCss(out, 'compare_desktop')).toContain('.rb { box-shadow: 0 0 0 2px $color.accent }');
  });

  it('colours the phone rings with the portrait ringColor and leaves the desktop rings on their side accents', () => {
    const out = expanded(phoneLook({ ring: 2, portrait: { ring: 6, ringColor: '$color.accent2' } }));

    expect(ringCss(out, 'compare_mobile')).toContain('.rb, .ra { box-shadow: 0 0 0 6px $color.accent2 }');
    expect(ringCss(out, 'compare_mobile')).not.toContain('.rb { box-shadow');
    expect(ringCss(out, 'compare_desktop')).toContain('.rb { box-shadow: 0 0 0 2px $color.accent }');
    expect(ringCss(out, 'compare_desktop')).toContain('.ra { box-shadow: 0 0 0 2px $color.brand }');
  });

  it('colours every ring with the top-level ringColor, and the portrait one wins on a phone', () => {
    const all = expanded(phoneLook({ ring: 2, ringColor: '#112233' }));
    const phoneOnly = expanded(phoneLook({ ring: 2, ringColor: '#112233', portrait: { ringColor: '#445566' } }));

    expect(ringCss(all, 'compare_mobile')).toContain('.rb, .ra { box-shadow: 0 0 0 2px #112233 }');
    expect(ringCss(all, 'compare_desktop')).toContain('.rb, .ra { box-shadow: 0 0 0 2px #112233 }');
    expect(ringCss(phoneOnly, 'compare_mobile')).toContain('0 0 0 2px #445566');
    expect(ringCss(phoneOnly, 'compare_desktop')).toContain('0 0 0 2px #112233');
  });

  it('colours the rings around phones the engine places (a top or a column right) the same way', () => {
    const out = expanded(phoneLook({ ring: 2, ringColor: '#112233', portrait: { top: 120, bottom: 54 } }));

    expect(rings(out, 'compare_mobile').map((ring: Bag) => ring.css)).toEqual([
      expect.stringContaining('.rb, .ra { box-shadow: 0 0 0 2px #112233 }'),
      expect.stringContaining('.rb, .ra { box-shadow: 0 0 0 2px #112233 }'),
    ]);
  });

  it('reads the portrait radius, border, padding and gap for the phone only', () => {
    const out = expanded(
      phoneLook({ paneRadius: 8, paneBorder: 0, portrait: { paneRadius: 24, paneBorder: 1, padding: 48, gap: 16 } })
    );
    const mobile = section(out, 'compare_mobile');
    const desktopLayout = section(out, 'compare_desktop').layout;

    expect(mobile.layout.panes.map((pane: Bag) => pane.radius)).toEqual([24, 24]);
    expect(mobile.layout.geometry).toMatchObject({ border: 1, padding: 48, gap: 16 });
    expect(desktopLayout.panes.map((pane: Bag) => pane.radius)).toEqual([8, 8]);
    expect(desktopLayout.geometry.border).toBe(0);
    expect(desktopLayout.geometry).toMatchObject({ padding: 32, gap: 32 });
  });

  it('lets a portrait ring of 0 switch the phone rings off and keeps the desktop ones', () => {
    const out = expanded(phoneLook({ ring: 4, portrait: { ring: 0 } }));

    expect(section(out, 'compare_mobile').inputs.map((input: Bag) => input.name)).not.toContain('pane_ring');
    expect(ringCss(out, 'compare_desktop')).toContain('0 0 0 4px');
  });

  it('keeps the fixed phone pane for the outer columns when only the ring is set for the phone', () => {
    const out = expanded(with_({ labels: { ...LABELS, columnSide: 'outer' }, layout: { portrait: { ring: 6 } } }));

    expect(geometry(out, 'compare_mobile')).not.toHaveProperty('pane');
    expect(ringCss(out, 'compare_mobile')).toContain('.p { width: 288px; height: 624px }');
    expect(ringCss(out, 'compare_mobile')).toContain('0 0 0 6px');
  });

  it('changes nothing without the new keys, an empty portrait group included', () => {
    for (const id of ['evidence', 'evidence-dark', 'evidence-house'] as const) {
      const base = expanded(with_({ labels: LABELS, layout: { ring: 2 } }), undefined, id);

      expect(expanded(with_({ labels: LABELS, layout: { ring: 2, portrait: {} } }), undefined, id)).toEqual(base);
    }
  });

  it('takes the portrait layout from the house style as from the content', () => {
    const out = expanded(with_({ labels: LABELS, viewports: [desktop, SIZED_PHONE] }), {
      evidence: { layout: { portrait: { top: 120, bottom: 54 } } },
    });

    expect(geometry(out, 'compare_mobile')).toMatchObject({ top: 120, bottom: 54, pane: 'fit' });
  });
});

describe('evidence template: the wipe look', () => {
  const [desktop] = CONTENT.viewports as Bag[];
  const wipeOf = (viewport: Bag, project?: Bag, id: ShellId = 'evidence'): Bag | undefined =>
    section(expanded(with_({ viewports: [viewport] }), project, id), 'compare_desktop').layout.wipe;

  it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
    '%s wipes from the right in 0.8 s with a handle by default, and takes wipeFrom per viewport',
    (id) => {
      expect(TEMPLATE_DESCRIPTORS[id].global.fields.viewports.items.properties.wipeFrom).toMatchObject({
        type: 'enum',
        options: ['right', 'left', 'top', 'bottom'],
      });
      expect(wipeOf({ ...desktop, reveal: 'wipe' }, undefined, id)).toEqual({
        from: 'right',
        duration: 0.8,
        ease: 'in-out',
        handle: true,
        divider: { color: '#FFFFFF' },
      });
      expect(wipeOf({ ...desktop, reveal: 'wipe', wipeFrom: 'bottom' }, undefined, id)?.from).toBe('bottom');
    }
  );

  it('takes the house wipe from motion.wipe, and the viewport still turns it', () => {
    const house = {
      evidence: { motion: { wipe: { from: 'left', duration: 1.2, ease: 'out', handle: false, color: '#000000' } } },
    };

    expect(wipeOf({ ...desktop, reveal: 'wipe' }, house)).toEqual({
      from: 'left',
      duration: 1.2,
      ease: 'out',
      handle: false,
      divider: { color: '#000000' },
    });
    expect(wipeOf({ ...desktop, reveal: 'wipe', wipeFrom: 'top' }, house)?.from).toBe('top');
  });

  it('shows the after highlight and callout once the sweep the engine draws has ended, never after the hold', () => {
    const compare = (viewport: Bag, project?: Bag) =>
      section(expanded(with_({ viewports: [viewport] }), project), 'compare_desktop');
    const afterOnly = {
      ...desktop,
      reveal: 'wipe',
      sides: [{ ...desktop.sides[0], highlight: undefined }, desktop.sides[1]],
    };
    const opacity = (cmp: Bag) => layer(cmp, 'after_callout').options.animate.opacity.map((key: Bag) => key.t);
    const wiped = compare(afterOnly);
    // 3 s asked on the 2.4 s hold: the sweep (and the cue) is clamped to half the hold.
    const long = compare(afterOnly, { evidence: { motion: { wipe: { duration: 3 } } } });

    expect(wiped.graphics.map((g: Bag) => g.at)).toEqual(['cue:wipe-end']);
    expect(wiped.cues['wipe-end']).toBeCloseTo(wiped.cues.hold + 0.8, 6);
    expect(long.cues['wipe-end']).toBeCloseTo(long.cues.hold + 1.2, 6);
    expect(long.cues['wipe-end']).toBeLessThan(long.cues['hold-end']);
    expect(opacity(wiped)?.slice(0, 2)).toEqual(['cue:wipe-end', 'cue:wipe-end + 0.2']);
    // Side by side, unchanged.
    expect(compare(desktop).graphics.map((g: Bag) => g.at)).toEqual(['cue:hold + 0.15', 'cue:hold + 0.15']);
    expect(opacity(compare(desktop))?.slice(0, 2)).toEqual(['cue:hold - 0.2', 'cue:hold']);
  });

  it('hands no wipe to a side-by-side comparison', () => {
    expect(wipeOf({ ...desktop, wipeFrom: 'top' })).toBeUndefined();
    expect(wipeOf(desktop)).toBeUndefined();
  });
});

describe('evidence template: the walkthrough and synthesis branches', () => {
  it('rounds the screen of a walkthrough with layout.screenRadius, focus or not, and never the panes of a compare', () => {
    const [compare] = CONTENT.viewports;
    const tour = {
      name: 'tour',
      mode: 'walkthrough',
      steps: [{ at: 1, text: 'Open the cart' }],
      sides: [compare.sides[1]],
    };
    const both = with_({ viewports: [compare, tour] });
    const tourOf = (evidence: Bag) => section(expanded(both, { evidence }), 'compare_tour');

    expect(tourOf({}).type).toBe('video');
    expect(tourOf({ layout: { screenRadius: 20 } }).layout).toMatchObject({
      type: 'walkthrough',
      geometry: { radius: 20 },
    });
    // The panes of a comparison keep their own key.
    expect(tourOf({ layout: { paneRadius: 20 } }).type).toBe('video');
    expect(
      section(expanded(both, { evidence: { layout: { screenRadius: 20 } } }), `compare_${compare.name}`).layout.panes[0]
        .radius
    ).toBe(8);
  });

  // `motion.spotlight: null` switches the comparison spotlight off only: the walkthrough keeps its own dim, and a
  // partial `motion.spotlight` falls back per key, so the layout's focus never carries a null.
  describe('the walkthrough spotlight under motion.spotlight', () => {
    const focused = {
      ...CONTENT,
      viewports: [
        {
          name: 'tour',
          mode: 'walkthrough',
          clipSeconds: 6,
          steps: [{ at: 1, text: 'Open the cart', focus: { x: 10, y: 10, w: 100, h: 50 } }],
          sides: [{ capture: 'raw/tour.webm' }],
        },
      ],
    };
    const focusOf = (project?: Bag, values: Bag = focused): Bag => {
      const out = expanded(values, project);

      return out.sections.find((entry: Bag) => entry.layout?.type === 'walkthrough').layout.focus;
    };
    const valid = (project?: Bag) =>
      new TemplateValidator().validateTemplate(template(), { fields: focused, project }).errors ?? [];

    it('keeps the spotlight with motion.spotlight null, in the house look, dim and colour left to it', () => {
      const project = { evidence: { motion: { spotlight: null } } };
      const focus = focusOf(project);

      // The null switch drops the keys rather than writing a null the layout would refuse.
      expect(focus.style).toBe('spotlight');
      expect(focus.look).toBe('rounded');
      expect(focus.dim).toBeUndefined();
      expect(focus.color ?? '#000000').toBe('#000000');
      expect(valid(project)).toEqual([]);
    });

    it("takes the colour given and leaves the dim to the look's when dim is left out", () => {
      const project = { evidence: { motion: { spotlight: { color: '#ff0000' } } } };
      const focus = focusOf(project);

      expect(focus).toMatchObject({ style: 'spotlight', look: 'rounded', color: '#ff0000' });
      expect(focus.dim).toBeUndefined();
      expect(valid(project)).toEqual([]);
    });

    it('takes the look and the keys that adjust it', () => {
      const project = {
        evidence: {
          motion: { spotlight: { look: 'lift', dim: 0.4, radius: 20, ring: { width: 3 }, lift: { shadow: 0.2 } } },
        },
      };
      const focus = focusOf(project);

      expect(focus).toMatchObject({ look: 'lift', dim: 0.4, radius: 20, ring: { width: 3 }, lift: { shadow: 0.2 } });
      expect(valid(project)).toEqual([]);
    });
  });

  // `motion.focus: zoom` reads its look from motion.zoom; `motion.zoom: null` leaves the layout's own defaults.
  describe('the walkthrough zoom under motion.zoom', () => {
    const focused = {
      ...CONTENT,
      viewports: [
        {
          name: 'tour',
          mode: 'walkthrough',
          clipSeconds: 6,
          steps: [{ at: 1, text: 'Open the cart', focus: { x: 10, y: 10, w: 100, h: 50 } }],
          sides: [{ capture: 'raw/tour.webm' }],
        },
      ],
    };
    const focusOf = (project?: Bag): Bag =>
      expanded(focused, project).sections.find((entry: Bag) => entry.layout?.type === 'walkthrough').layout.focus;
    const valid = (project?: Bag) =>
      new TemplateValidator().validateTemplate(template(), { fields: focused, project }).errors ?? [];

    it('takes motion.zoom.ramp and motion.zoom.scale', () => {
      const project = { evidence: { motion: { focus: 'zoom', zoom: { ramp: 0.5, scale: 2 } } } };

      expect(focusOf(project)).toMatchObject({ style: 'zoom', ramp: 0.5, scale: 2 });
      expect(valid(project)).toEqual([]);
    });

    it('refuses a ramp the walkthrough zoom cannot take at motion.zoom.ramp, never at an expanded section', () => {
      for (const ramp of [0, 2.5]) {
        const errors = valid({ evidence: { motion: { focus: 'zoom', zoom: { ramp } } } });

        // The path docs/evidence-video.md names: the config key, under its `evidence` block.
        expect(errors.map((error: Bag) => `${error.code} ${error.path}`)).toEqual([
          'evidence_focus_ramp evidence.motion.zoom.ramp',
        ]);
      }
    });

    it('fits the region with the default ramp when motion.zoom is null', () => {
      const project = { evidence: { motion: { focus: 'zoom', zoom: null } } };
      const focus = focusOf(project);

      expect(focus.style).toBe('zoom');
      expect(focus.ramp ?? 0.4).toBe(0.4);
      expect(focus.scale).toBeUndefined();
      expect(valid(project)).toEqual([]);
    });
  });

  // A side's cursor names its pointer track; the house says how it looks (evidence.cursor).
  describe('the walkthrough cursor', () => {
    const walk = (side: Bag): Bag => ({
      ...CONTENT,
      viewports: [
        { name: 'tour', mode: 'walkthrough', clipSeconds: 6, steps: [{ at: 1, text: 'Open the cart' }], sides: [side] },
      ],
    });
    const cursorOf = (values: Bag, project?: Bag, id: ShellId = 'evidence'): Bag | undefined =>
      expanded(values, project, id).sections.find((entry: Bag) => entry.layout?.type === 'walkthrough')?.layout.cursor;
    const valid = (project: Bag | undefined, values: Bag) =>
      new TemplateValidator().validateTemplate(template(), { fields: values, project }).errors ?? [];

    it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
      '%s draws the side cursor with the house defaults, offset for the recorder',
      (id) => {
        const cursor = cursorOf(walk({ capture: 'raw/tour.webm', cursor: 'raw/tour.cursor.json' }), undefined, id);

        expect(cursor).toMatchObject({
          track: 'raw/tour.cursor.json',
          offset: -0.04,
          skin: 'arrow',
          smoothing: 'medium',
          click: { effect: 'ripple', pressScale: 0.85 },
          idle: { after: 1.5, fade: 0.25 },
        });
        // A theme token, resolved with the theme at render time.
        expect(cursor?.click.color).toBe('#7C83FD');
      }
    );

    it('takes the look from evidence.cursor, key by key', () => {
      const project = { evidence: { cursor: { skin: 'hand', size: 1.4, click: { pressScale: 0.9 }, idle: false } } };
      const values = walk({ capture: 'raw/tour.webm', cursor: 'raw/tour.cursor.json' });
      const cursor = cursorOf(values, project);

      expect(cursor).toMatchObject({
        skin: 'hand',
        size: 1.4,
        click: { effect: 'ripple', pressScale: 0.9 },
        idle: false,
      });
      const errors = new TemplateValidator().validateTemplate(template(), { fields: values, project }).errors ?? [];

      expect(errors).toEqual([]);
    });

    describe('on a phone viewport (evidence.cursor.portraitSkin)', () => {
      const phone = (orientation: string, viewCursor?: Bag): Bag => ({
        ...CONTENT,
        viewports: [
          {
            name: 'tour',
            mode: 'walkthrough',
            orientation,
            clipSeconds: 6,
            steps: [{ at: 1, text: 'Open the cart' }],
            ...(viewCursor && { cursor: viewCursor }),
            sides: [{ capture: 'raw/tour.webm', cursor: 'raw/tour.cursor.json' }],
          },
        ],
      });
      const skinOf = (values: Bag, id: ShellId, project?: Bag) => cursorOf(values, project, id)?.skin;

      it('the house shell draws a portrait viewport with the touch point and a landscape one with the arrow', () => {
        expect(skinOf(phone('portrait'), 'evidence-house')).toBe('touch');
        expect(skinOf(phone('landscape'), 'evidence-house')).toBe('arrow');
      });

      it('the viewport own cursor.skin wins over portraitSkin', () => {
        expect(skinOf(phone('portrait', { skin: 'hand' }), 'evidence-house')).toBe('hand');
      });

      it('the plain shells keep the arrow on a portrait viewport', () => {
        expect(skinOf(phone('portrait'), 'evidence')).toBe('arrow');
        expect(skinOf(phone('portrait'), 'evidence-dark')).toBe('arrow');
      });

      it('evidence.cursor.portraitSkin sets it in a plain shell, and null in the house shell gives it back', () => {
        const set = { evidence: { cursor: { portraitSkin: 'hand' } } };
        const off = { evidence: { cursor: { portraitSkin: null } } };

        expect(skinOf(phone('portrait'), 'evidence', set)).toBe('hand');
        expect(skinOf(phone('landscape'), 'evidence', set)).toBe('arrow');
        expect(skinOf(phone('portrait'), 'evidence-house', off)).toBe('arrow');
      });

      it('falls back to evidence.cursor.skin when portraitSkin is null', () => {
        const project = { evidence: { cursor: { skin: 'hand', portraitSkin: null } } };

        expect(skinOf(phone('portrait'), 'evidence', project)).toBe('hand');
      });

      describe('with follow: page (a phone has no hover, so the page sprites never replace the touch point)', () => {
        const followOf = (values: Bag, id: ShellId, project?: Bag) => cursorOf(values, project, id)?.follow;
        const page = { evidence: { cursor: { follow: 'page' } } };

        it('keeps the touch point on a portrait viewport', () => {
          expect(followOf(phone('portrait'), 'evidence-house', page)).toBe('pointer');
          expect(skinOf(phone('portrait'), 'evidence-house', page)).toBe('touch');
        });

        it('still follows the page on a landscape viewport', () => {
          expect(followOf(phone('landscape'), 'evidence-house', page)).toBe('page');
        });

        it('lets the viewport own cursor.follow win', () => {
          expect(followOf(phone('portrait', { follow: 'page' }), 'evidence-house', page)).toBe('page');
        });

        it('follows the page on a portrait viewport when portraitSkin is null', () => {
          const off = { evidence: { cursor: { follow: 'page', portraitSkin: null } } };

          expect(followOf(phone('portrait'), 'evidence-house', off)).toBe('page');
        });
      });
    });

    it('leaves a walkthrough without a cursor as it was', () => {
      expect(cursorOf(walk({ capture: 'raw/tour.webm' }))).toBeUndefined();
    });

    it('takes follow and loop from evidence.cursor', () => {
      const project = { evidence: { cursor: { follow: 'page', loop: { duration: 0.5 } } } };
      const values = walk({ capture: 'raw/tour.webm', cursor: 'raw/tour.cursor.json' });

      expect(cursorOf(values, project)).toMatchObject({ follow: 'page', loop: { duration: 0.5 } });
      expect(valid(project, values)).toEqual([]);
    });

    it('draws no cursor when evidence.cursor.visible is false, whatever the track', () => {
      const project = { evidence: { cursor: { visible: false } } };
      const values = walk({ capture: 'raw/tour.webm', cursor: 'raw/tour.cursor.json' });

      expect(cursorOf(values, project)).toBeUndefined();
      expect(valid(project, values)).toEqual([]);
    });

    // A viewport restyles its own cursor over the house one: a light arrow on a dark interface, the page cursor.
    const restyled = (cursor: Bag): Bag => ({
      ...CONTENT,
      viewports: [
        {
          name: 'tour',
          mode: 'walkthrough',
          clipSeconds: 6,
          steps: [{ at: 1, text: 'Open the cart' }],
          cursor,
          sides: [{ capture: 'raw/tour.webm', cursor: 'raw/tour.cursor.json' }],
        },
        {
          name: 'plain',
          mode: 'walkthrough',
          clipSeconds: 6,
          steps: [{ at: 1, text: 'Open the cart' }],
          sides: [{ capture: 'raw/plain.webm', cursor: 'raw/plain.cursor.json' }],
        },
      ],
    });
    const cursorsOf = (values: Bag, project?: Bag): Array<Bag | undefined> =>
      expanded(values, project)
        .sections.filter((entry: Bag) => entry.layout?.type === 'walkthrough')
        .map((entry: Bag) => entry.layout.cursor);

    it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
      '%s lets a viewport restyle its cursor over the house look, and leaves the others alone',
      (id) => {
        const project = { evidence: { cursor: { skin: 'hand', size: 1.2, color: '#222222' } } };
        const values = restyled({ skin: 'arrow-light', size: 1.5, follow: 'page', loop: 0.8 });
        const [own, house] = expanded(values, project, id)
          .sections.filter((entry: Bag) => entry.layout?.type === 'walkthrough')
          .map((entry: Bag) => entry.layout.cursor);

        expect(own).toMatchObject({ skin: 'arrow-light', size: 1.5, color: '#222222', follow: 'page' });
        expect(own.loop).toEqual({ duration: 0.8 });
        expect(house).toMatchObject({ skin: 'hand', size: 1.2, color: '#222222' });
        expect(house.follow ?? 'pointer').toBe('pointer');
        expect(house.loop ?? false).toBe(false);
      }
    );

    it('hides the cursor of a viewport whose cursor skin is none, and keeps the others', () => {
      const values = restyled({ skin: 'none' });

      // Without a focus, the hidden viewport needs no walkthrough layout at all: only the other one draws.
      expect(cursorsOf(values).map((cursor) => cursor?.track)).toEqual(['raw/plain.cursor.json']);
      expect(cursorsOf(values)[0]).toMatchObject({ skin: 'arrow' });
      expect(valid(undefined, values)).toEqual([]);
    });

    it('validates a viewport cursor style', () => {
      expect(valid(undefined, restyled({ skin: 'arrow-bold', outline: '#ff0000', follow: 'page', loop: 1 }))).toEqual(
        []
      );
      expect(valid(undefined, restyled({ skin: 'pencil' }))).not.toEqual([]);
    });

    // #261: a walkthrough with no track gets a cursor made from its steps' focus regions.
    const synthesized = (cursor: Bag | undefined, capture: Bag = {}): Bag => ({
      ...CONTENT,
      viewports: [
        {
          name: 'tour',
          mode: 'walkthrough',
          clipSeconds: 6,
          steps: [
            { at: 1, text: 'Open the cart', focus: { x: 40, y: 40, w: 200, h: 100 } },
            { at: 3, text: 'Pay' },
          ],
          ...(cursor && { cursor }),
          sides: [{ capture: 'raw/tour.webm', ...capture }],
        },
      ],
    });
    const synthesizedOf = (values: Bag, project?: Bag, id: ShellId = 'evidence'): Bag | undefined =>
      expanded(values, project, id).sections.find((entry: Bag) => entry.layout?.type === 'walkthrough')?.layout.cursor;
    const houseOn = { evidence: { cursor: { synthesize: true } } };

    it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
      '%s makes a cursor from the steps when the house asks, with no track',
      (id) => {
        const cursor = synthesizedOf(synthesized(undefined), houseOn, id);

        expect(cursor).toMatchObject({ synthesize: true, skin: 'arrow' });
        expect(cursor?.track).toBeUndefined();
        expect(valid(houseOn, synthesized(undefined))).toEqual([]);
      }
    );

    it('draws no cursor without the house key, and a viewport can ask for one', () => {
      expect(synthesizedOf(synthesized(undefined))).toBeUndefined();
      expect(synthesizedOf(synthesized({ synthesize: 'on' }))).toMatchObject({ synthesize: true });
      expect(valid(undefined, synthesized({ synthesize: 'on' }))).toEqual([]);
    });

    it('lets a viewport switch the house synthesis off', () => {
      expect(synthesizedOf(synthesized({ synthesize: 'off' }), houseOn)).toBeUndefined();
    });

    it('keeps a recorded track next to the synthesis, and a hidden cursor hidden', () => {
      const withTrack = synthesizedOf(synthesized(undefined, { cursor: 'raw/tour.cursor.json' }), houseOn);

      expect(withTrack).toMatchObject({ track: 'raw/tour.cursor.json', synthesize: true });
      expect(
        synthesizedOf(synthesized(undefined), { evidence: { cursor: { synthesize: true, visible: false } } })
      ).toBe(undefined);
    });

    it('rejects a viewport synthesize that is not on or off', () => {
      expect(valid(undefined, synthesized({ synthesize: 'maybe' }))).not.toEqual([]);
    });

    // #262: a soft click at each press of the drawn cursor.
    const tour = (cursor?: Bag): Bag => ({
      ...CONTENT,
      viewports: [
        {
          name: 'tour',
          mode: 'walkthrough',
          clipSeconds: 6,
          steps: [{ at: 1, text: 'Open the cart' }],
          ...(cursor && { cursor }),
          sides: [{ capture: 'raw/tour.webm', cursor: 'raw/tour.cursor.json' }],
        },
      ],
    });
    const soundOf = (values: Bag, project?: Bag, id: ShellId = 'evidence') =>
      cursorOf(values, project, id)?.click.sound;

    it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
      '%s clicks softly when the house asks, true or with a volume, and not otherwise',
      (id) => {
        expect(soundOf(tour(), undefined, id)).toBeUndefined();
        expect(soundOf(tour(), { evidence: { cursor: { click: { sound: true } } } }, id)).toBe(true);
        expect(soundOf(tour(), { evidence: { cursor: { click: { sound: { volume: 0.1 } } } } }, id)).toEqual({
          volume: 0.1,
        });
        expect(valid({ evidence: { cursor: { click: { sound: { volume: 0.1 } } } } }, tour())).toEqual([]);
        expect(valid({ evidence: { cursor: { click: { sound: { volume: 3 } } } } }, tour())).not.toEqual([]);
      }
    );

    it('lets a viewport switch the click on or off, both ways', () => {
      const house = { evidence: { cursor: { click: { sound: { volume: 0.2 } } } } };

      expect(soundOf(tour({ click: { sound: 'on' } }))).toBe(true);
      expect(soundOf(tour({ click: { sound: 'on' } }), house)).toEqual({ volume: 0.2 });
      expect(soundOf(tour({ click: { sound: 'off' } }), house)).toBeUndefined();
      expect(valid(undefined, tour({ click: { sound: 'on' } }))).toEqual([]);
      expect(valid(undefined, tour({ click: { sound: 'loud' } }))).not.toEqual([]);
    });

    // #260: a viewport switches a house option off as well as on.
    it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
      '%s lets a viewport switch the house loop, shadow, smoothing, click and idle off',
      (id) => {
        const project = { evidence: { cursor: { loop: { duration: 0.5 }, smoothing: 'high' } } };
        const values = restyled({ loop: 0, shadow: 'off', smoothing: 'off', click: { effect: 'none' }, idle: 'off' });
        const [own, house] = expanded(values, project, id)
          .sections.filter((entry: Bag) => entry.layout?.type === 'walkthrough')
          .map((entry: Bag) => entry.layout.cursor);

        expect(own).toMatchObject({ loop: false, shadow: false, smoothing: 'off', idle: false });
        expect(own.click.effect).toBe('none');
        expect(house).toMatchObject({ loop: { duration: 0.5 }, shadow: true, smoothing: 'high' });
        expect(house.click.effect).toBe('ripple');
        expect(house.idle).toEqual({ after: 1.5, fade: 0.25 });
        expect(valid(project, values)).toEqual([]);
      }
    );

    it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
      '%s lets a viewport bring back a cursor the house hides, its shadow and its idle fade',
      (id) => {
        const project = { evidence: { cursor: { visible: false, shadow: false, idle: false } } };
        const values = restyled({ visible: 'on', shadow: 'on', idle: 'on' });
        const [own, ...others] = expanded(values, project, id)
          .sections.filter((entry: Bag) => entry.layout?.type === 'walkthrough')
          .map((entry: Bag) => entry.layout.cursor);

        expect(own).toMatchObject({ track: 'raw/tour.cursor.json', shadow: true, idle: { after: 1.5, fade: 0.25 } });
        expect(others.every((cursor: unknown) => cursor === undefined)).toBe(true);
        expect(valid(project, values)).toEqual([]);
      }
    );

    it('keeps the house idle timing for a viewport that switches idle on', () => {
      const project = { evidence: { cursor: { idle: { after: 3, fade: 0.5 } } } };

      expect(cursorsOf(restyled({ idle: 'on' }), project)[0]?.idle).toEqual({ after: 3, fade: 0.5 });
    });

    // #260 review: a viewport loop is 0 (off) or 0.1 to 5, refused at the field, never at an expanded section.
    it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
      '%s takes a viewport loop of 0 or 0.1 to 5, and refuses one between at the field',
      (id) => {
        const errorsOf = (loop: number) =>
          new TemplateValidator().validateTemplate(template(id), { fields: restyled({ loop }) }).errors ?? [];

        expect(errorsOf(0)).toEqual([]);
        expect(errorsOf(0.1)).toEqual([]);

        for (const loop of [0.05, 5.5]) {
          const errors = errorsOf(loop);

          expect(errors).not.toEqual([]);
          // The field refuses it, naming the key: `viewports[0].cursor.loop`, never an expanded section's layout.
          expect(errors.map((error: Bag) => `${error.code} ${error.path}`)).toEqual([
            'field_type_mismatch global.fields.viewports',
          ]);
          expect(errors[0].message).toContain(`viewports[0].cursor.loop: ${loop} is`);
        }
      }
    );

    it('hides a viewport cursor with visible off, and skin none wins over visible on', () => {
      expect(cursorsOf(restyled({ visible: 'off' })).map((cursor) => cursor?.track)).toEqual(['raw/plain.cursor.json']);
      expect(cursorsOf(restyled({ visible: 'on', skin: 'none' })).map((cursor) => cursor?.track)).toEqual([
        'raw/plain.cursor.json',
      ]);
    });

    // #260: a project's own cursor image, from the house look or the content, through every template.
    it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
      '%s hands a custom cursor image skin to the layout, and a viewport built-in skin replaces it',
      (id) => {
        const skin = { image: 'assets/pen.png', hotspot: [3, 2] };
        const project = { evidence: { cursor: { skin } } };
        const values = restyled({ skin: 'hand' });
        const [own, house] = expanded(values, project, id)
          .sections.filter((entry: Bag) => entry.layout?.type === 'walkthrough')
          .map((entry: Bag) => entry.layout.cursor);

        expect(house.skin).toEqual(skin);
        expect(own.skin).toBe('hand');
        expect(valid(project, values)).toEqual([]);
        expect(valid({ evidence: { cursor: { skin: { image: 'pen.svg', hotspot: [0, 0] } } } }, values)).not.toEqual(
          []
        );
      }
    );

    it('refuses a viewport switch other than on or off', () => {
      expect(valid(undefined, restyled({ visible: true }))).not.toEqual([]);
      expect(valid(undefined, restyled({ shadow: 'maybe' }))).not.toEqual([]);
    });
  });

  // #259: a compare side's cursor draws on its own pane, with the same house look.
  describe('the compare pane cursors', () => {
    const compare = (sides: Bag[], extra: Bag = {}): Bag => ({
      ...CONTENT,
      viewports: [{ name: 'desktop', sides, ...extra }],
    });
    const panesOf = (values: Bag, project?: Bag, id: ShellId = 'evidence'): Bag[] =>
      expanded(values, project, id).sections.find((entry: Bag) => entry.layout?.type === 'comparison')?.layout.panes;
    const valid = (project: Bag | undefined, values: Bag) =>
      new TemplateValidator().validateTemplate(template(), { fields: values, project }).errors ?? [];

    it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
      '%s draws each side its own cursor, with the house defaults',
      (id) => {
        const values = compare([
          { capture: 'raw/before.webm', cursor: 'raw/before.cursor.json' },
          { capture: 'raw/after.webm', cursor: 'raw/after.cursor.json' },
        ]);
        const [before, after] = panesOf(values, undefined, id);

        expect(before.cursor).toMatchObject({ track: 'raw/before.cursor.json', offset: -0.04, skin: 'arrow' });
        expect(after.cursor).toMatchObject({ track: 'raw/after.cursor.json', idle: { after: 1.5, fade: 0.25 } });
        expect(after.cursor.click.color).toBe('#7C83FD');
      }
    );

    it('clicks on both panes when the house asks, and a viewport switches it both ways (#262)', () => {
      const values = (cursor?: Bag) =>
        compare(
          [
            { capture: 'raw/before.webm', cursor: 'raw/before.cursor.json' },
            { capture: 'raw/after.webm', cursor: 'raw/after.cursor.json' },
          ],
          cursor ? { cursor } : {}
        );
      const sounds = (v: Bag, project?: Bag) => panesOf(v, project).map((pane) => pane.cursor.click.sound);
      const house = { evidence: { cursor: { click: { sound: true } } } };

      expect(sounds(values())).toEqual([undefined, undefined]);
      expect(sounds(values(), house)).toEqual([true, true]);
      expect(sounds(values({ click: { sound: 'on' } }))).toEqual([true, true]);
      expect(sounds(values({ click: { sound: 'off' } }), house)).toEqual([undefined, undefined]);
      expect(valid(house, values()).filter((finding) => finding.code !== 'evidence_pane_title')).toEqual([]);
    });

    it('draws only the side that gives a track, and leaves a compare without one as it was', () => {
      const one = panesOf(
        compare([{ capture: 'raw/before.webm' }, { capture: 'raw/after.webm', cursor: 'raw/a.json' }])
      );
      const none = panesOf(compare([{ capture: 'raw/before.webm' }, { capture: 'raw/after.webm' }]));

      expect(one[0].cursor).toBeUndefined();
      expect(one[1].cursor.track).toBe('raw/a.json');
      expect(none.every((pane: Bag) => pane.cursor === undefined)).toBe(true);
    });

    it('takes the house look and motionBlur, the viewport look, and hides with visible false or skin none', () => {
      const sides = [
        { capture: 'raw/before.webm', cursor: 'raw/before.cursor.json', pane: { title: 'Before' } },
        { capture: 'raw/after.webm', cursor: 'raw/after.cursor.json', pane: { title: 'After' } },
      ];
      const project = { evidence: { cursor: { skin: 'hand', motionBlur: { threshold: 8 } } } };
      const [own] = panesOf(compare(sides, { cursor: { skin: 'arrow-light', size: 1.5 } }), project);

      expect(own.cursor).toMatchObject({ skin: 'arrow-light', size: 1.5, motionBlur: { threshold: 8 } });
      expect(valid(project, compare(sides, { reveal: 'wipe' }))).toEqual([]);
      expect(panesOf(compare(sides), { evidence: { cursor: { visible: false } } })[1].cursor).toBeUndefined();
      expect(panesOf(compare(sides, { cursor: { skin: 'none' } }))[0].cursor).toBeUndefined();
    });

    it('lets a compare viewport bring back a hidden house cursor and switch its options off', () => {
      const sides = [
        { capture: 'raw/before.webm', cursor: 'raw/before.cursor.json', pane: { title: 'Before' } },
        { capture: 'raw/after.webm', cursor: 'raw/after.cursor.json', pane: { title: 'After' } },
      ];
      const project = { evidence: { cursor: { visible: false, loop: true } } };
      const own = { visible: 'on', loop: 0, shadow: 'off', smoothing: 'low', click: { effect: 'none' }, idle: 'off' };
      const panes = panesOf(compare(sides, { cursor: own }), project);

      expect(panes[0].cursor).toMatchObject({ loop: false, shadow: false, smoothing: 'low', idle: false });
      expect(panes[1].cursor.click.effect).toBe('none');
      expect(panesOf(compare(sides, { cursor: { visible: 'off' } }))[1].cursor).toBeUndefined();
    });

    it('validates a walkthrough cursor with motionBlur from the house look', () => {
      const values = {
        ...CONTENT,
        viewports: [
          {
            name: 'tour',
            mode: 'walkthrough',
            clipSeconds: 6,
            steps: [{ at: 1, text: 'Go' }],
            sides: [{ capture: 'raw/t.webm', cursor: 'raw/t.json' }],
          },
        ],
      };
      const project = { evidence: { cursor: { motionBlur: true } } };
      const layout = expanded(values, project).sections.find(
        (entry: Bag) => entry.layout?.type === 'walkthrough'
      )?.layout;

      expect(layout.cursor.motionBlur).toBe(true);
      expect(valid(project, values)).toEqual([]);
    });
  });

  const fieldsOf = (id: ShellId): Bag => TEMPLATE_DESCRIPTORS[id].global.fields;
  const refs = (node: unknown, ref: string): number => {
    if (Array.isArray(node)) return node.reduce((sum: number, item) => sum + refs(item, ref), 0);

    if (node === null || typeof node !== 'object') return 0;

    const own = (node as Bag).ref === ref ? 1 : 0;

    return own + Object.values(node).reduce((sum: number, item) => sum + refs(item, ref), 0);
  };

  it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
    '%s declares mode, steps and synthesis and holds one ref of each branch',
    (id) => {
      const properties = fieldsOf(id).viewports.items.properties;

      expect(properties.mode.options).toEqual(['compare', 'walkthrough']);
      expect(properties.reveal).toMatchObject({
        options: ['side-by-side', 'sequence', 'wipe'],
        default: 'side-by-side',
      });
      expect(properties.steps.maxItems).toBe(12);
      expect(fieldsOf(id).synthesis.properties.points).toMatchObject({ minItems: 1, maxItems: 3, required: true });
      expect(refs(TEMPLATE_DESCRIPTORS[id].sections, 'evidence-walkthrough')).toBe(1);
      // The synthesis, and the cards of the content's sections at each anchor: after the intro, after a viewport, at
      // the end (tests/evidence-sections.test.ts).
      expect(refs(TEMPLATE_DESCRIPTORS[id].sections, 'evidence-synthesis')).toBe(4);
    }
  );
});

describe('evidence template: the music bed (#262)', () => {
  const bedOf = (project?: Bag, id: ShellId = 'evidence', values: Bag = CONTENT): Bag =>
    expanded(values, project, id).global;
  const valid = (project?: Bag, values: Bag = CONTENT) =>
    new TemplateValidator().validateTemplate(template(), { fields: values, project }).errors ?? [];

  it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
    '%s plays no music unless evidence.music names a file',
    (id) => {
      const global = bedOf(undefined, id);

      expect(global).not.toHaveProperty('music');
      expect(global).not.toHaveProperty('musicEnabled');
      expect(bedOf({ evidence: { music: { volume: 0.3 } } }, id)).not.toHaveProperty('music');
    }
  );

  it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
    '%s lays the bed under the whole video, quiet by default',
    (id) => {
      const global = bedOf({ evidence: { music: { src: 'brand/bed.mp3' } } }, id);

      expect(global).toMatchObject({
        musicEnabled: true,
        music: { name: 'evidence-bed', url: 'brand/bed.mp3' },
        audio: { musicVolume: 0.12 },
      });
    }
  );

  it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
    '%s plays a library track by its id, quiet by default, and a track beats a src',
    (id) => {
      expect(bedOf({ evidence: { music: { track: 'lofi-chill' } } }, id)).toMatchObject({
        musicEnabled: true,
        music: { name: 'lofi-chill' },
        audio: { musicVolume: 0.12 },
      });
      expect(bedOf({ evidence: { music: { track: 'lofi-chill' } } }, id).music).not.toHaveProperty('url');
      expect(bedOf({ evidence: { music: { track: 'lofi-chill', src: 'brand/bed.mp3' } } }, id).music).toEqual({
        name: 'lofi-chill',
      });
    }
  );

  it('plays no music when the content file sets music to null, whatever the project file names', () => {
    for (const music of [{ track: 'lofi-chill' }, { src: 'brand/bed.mp3' }]) {
      const global = bedOf({ evidence: { music } }, 'evidence', { ...CONTENT, music: null });

      expect(global).not.toHaveProperty('music');
      expect(global).not.toHaveProperty('musicEnabled');
    }
  });

  it('leaves a library track to a logo beat with media, like a file bed', () => {
    const beat = { cards: { logoBeat: { media: 'brand/beat.mp4' } } };

    expect(bedOf({ evidence: { music: { track: 'lofi-chill' }, ...beat } })).not.toHaveProperty('musicEnabled');
  });

  it('lists in the engine every track of the music library, and no other', () => {
    expect([...EVIDENCE_MUSIC_TRACKS]).toEqual(MUSIC_LIBRARY.map((track) => track.id));
  });

  it('takes the volume, and lets the content file override the project', () => {
    const project = { evidence: { music: { src: 'brand/bed.mp3', volume: 0.2 } } };

    expect(bedOf(project).audio).toEqual({ musicVolume: 0.2 });
    expect(bedOf(project, 'evidence', { ...CONTENT, music: { src: 'raw/other.mp3', volume: 0.05 } })).toMatchObject({
      music: { url: 'raw/other.mp3' },
      audio: { musicVolume: 0.05 },
    });
    expect(valid(project)).toEqual([]);
  });

  it('leaves the music slot to a logo beat: its sound, or its silence', () => {
    const beat = { media: 'brand/logo.gif', audio: 'brand/jingle.m4a' };
    const bed = { src: 'brand/bed.mp3' };

    expect(bedOf({ evidence: { music: bed, cards: { logoBeat: beat } } }).music).toMatchObject({ name: 'logo-beat' });
    expect(bedOf({ evidence: { music: bed, cards: { logoBeat: { media: 'brand/logo.gif' } } } })).not.toHaveProperty(
      'music'
    );
  });
});

// The cards hold the copy the content schema allows. The evidence-house intro gave the summary a 40 px box that held
// one line: an 85-character summary wrapped onto two and was cut at its top and its bottom. Every card copy is now
// measured in the fonts the render draws it with (html_text_overflow), and the boxes hold what the schema allows.
describe('evidence template: the copy fits its boxes', () => {
  const SHELLS = ['evidence', 'evidence-dark', 'evidence-house'] as const;
  const LONG = 'Open the settings, pick a cursor image, then hover the page text to see the I-beam back';
  const CURSOR: Bag = {
    summary: 'Viewport cursor switches both ways, the I-beam over page text, your own cursor image',
    intro: { headline: 'YOUR CURSOR, YOUR RULES' },
  };
  const fitErrors = async (id: ShellId, values: Bag) =>
    (await nodeLabelFit(template(id), { fields: values, project: { name: 'LeClap' } })).errors.map(
      (error) => `${error.code} ${error.path}: ${error.message}`
    );

  it.each(SHELLS)('%s holds a two-line summary under the headline, on the intro and the outro', async (id) => {
    await expect(fitErrors(id, with_({ ...CURSOR, outro: { ...CONTENT.outro, summary: true } }))).resolves.toEqual([]);
  });

  it.each(SHELLS)('%s holds a 90-character outro subtitle', async (id) => {
    await expect(fitErrors(id, with_({ outro: { ...CONTENT.outro, subtitle: LONG } }))).resolves.toEqual([]);
  });

  const withCallout = (callout: string): Bag =>
    with_({
      viewports: CONTENT.viewports.map((viewport: Bag) => ({
        ...viewport,
        sides: viewport.sides.map((side: Bag) => ({ ...side, callout })),
      })),
    });

  it.each(['evidence', 'evidence-dark'] as const)('%s holds a 44-character callout in its pill', async (id) => {
    await expect(fitErrors(id, withCallout('The cart drawer opens and confirms the item'))).resolves.toEqual([]);
  });

  it('refuses a callout that leaves the pane title of the evidence-house row no room', async () => {
    const errors = await fitErrors('evidence-house', withCallout('The cart drawer opens and confirms the item'));

    expect(errors.length).toBeGreaterThan(0);
    expect(
      errors.every((error) => /^html_text_overflow viewports\[0\]\.sides\[[01]\]\.pane\.title: /.test(error))
    ).toBe(true);
  });

  it('gives the evidence-house summary room for two lines around the axis of one', () => {
    const intro = section(expanded(with_(CURSOR), undefined, 'evidence-house'), 'evidence_intro');
    const summary = layer(intro, 'summary');

    expect(summary).toMatchObject({ width: 864, height: 64, options: { position: '208:396' } });
    expect(summary.css).toContain('line-height: 32px');
  });

  it('refuses copy its box cannot hold, naming the field, the lines it takes and the lines the box holds', async () => {
    const subtitle = `${LONG} ${LONG} and then the drawer, the toast and the badge on the cart icon`;
    const errors = await fitErrors(
      'evidence-house',
      with_({ outro: { ...CONTENT.outro, subtitle, subtitleLength: 240 } })
    );

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(
      /^html_text_overflow outro\.subtitle: the copy wraps onto [3-9] lines in the subtitle layer of evidence_outro, its 600×52 px box holds 2: it is cut at the box edge$/
    );
  });
});

describe('evidence template: wide and dense screens', () => {
  const validationErrors = (descriptor: Bag) => new TemplateValidator().validateTemplate(descriptor).errors ?? [];
  const [compare] = CONTENT.viewports;
  const closeUp = { x: 700, y: 380, w: 480, h: 160 };
  const viewportsOf = (over: Bag, side: Bag = {}) =>
    with_({ viewports: [{ ...compare, ...over, sides: compare.sides.map((entry: Bag) => ({ ...entry, ...side })) }] });

  it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
    'plays the before then the after over the full width with reveal sequence (%s)',
    (id) => {
      const out = expanded(viewportsOf({ reveal: 'sequence' }), { evidence: { layout: { screenRadius: 16 } } }, id);
      const [before, after] = ['compare_desktop_before', 'compare_desktop_after'].map((name) => section(out, name));

      expect(names(out)).toEqual([
        'evidence_intro',
        'compare_desktop_before',
        'compare_desktop_after',
        'evidence_outro',
      ]);
      expect(before.transition).toEqual({ type: 'fade', duration: 0.4 });
      expect(after).not.toHaveProperty('transition');

      for (const [pass, side] of [
        [before, compare.sides[0]],
        [after, compare.sides[1]],
      ]) {
        const { x, y, w, h } = side.highlight;

        expect(pass.options.duration).toBe(6);
        expect(pass.cues.hold).toBe(compare.freeze.at);
        expect(pass.layout).toMatchObject({
          type: 'walkthrough',
          source: side.capture,
          geometry: { padding: 32, radius: 16 },
          focus: { style: 'highlight', steps: [{ at: compare.freeze.at, rect: { x, y, w, h } }] },
        });
        expect(pass.inputs.map((input: Bag) => input.name)).toEqual([
          'header',
          expect.stringMatching(/^(before|after)_row$/),
          expect.stringMatching(/^(before|after)_text$/),
        ]);
      }

      // The two screens sit in the same place, so the fade moves nothing but the picture.
      expect(before.layout.geometry).toEqual(after.layout.geometry);
      expect(validationErrors(out)).toEqual([]);
    }
  );

  it('sets the copy of a sequence beside tall captures', () => {
    const pass = section(
      expanded(viewportsOf({ reveal: 'sequence', orientation: 'portrait' })),
      'compare_desktop_after'
    );

    expect(pass.layout.geometry).toMatchObject({ top: 76, bottom: 20 });
    expect(layer(pass, 'after_column')).toMatchObject({ width: 280, options: { position: '32:96' } });
  });

  it('adds a close-up after the comparison, whatever the reveal, for the length of the hold', () => {
    for (const reveal of ['side-by-side', 'sequence']) {
      const out = expanded(viewportsOf({ reveal, hold: 3 }, { closeUp }));
      const last = section(out, 'compare_desktop_close_up');

      expect(names(out).at(-2)).toBe('compare_desktop_close_up');
      expect(last.layout).toMatchObject({
        duration: 3,
        still: compare.freeze.at,
        geometry: { arrange: 'stack' },
        panes: [
          { source: compare.sides[0].capture, crop: closeUp },
          { source: compare.sides[1].capture, crop: closeUp },
        ],
      });
      expect(last.layout).not.toHaveProperty('hold');
      expect(last.graphics.map((frame: Bag) => frame.target)).toEqual(['pane:0', 'pane:1']);
      expect(validationErrors(out)).toEqual([]);
    }

    expect(
      section(expanded({ ...viewportsOf({}, { closeUp }), motion: { hold: null } }), 'compare_desktop_close_up').layout
        .duration
    ).toBe(2.4);
  });

  it('adds nothing without them', () => {
    expect(names(expanded(viewportsOf({ reveal: 'side-by-side' })))).toEqual(names(expanded(viewportsOf({}))));
    expect(expanded(viewportsOf({ reveal: 'side-by-side' }))).toEqual(expanded(viewportsOf({})));
  });
});

describe('evidence template: an image behind every section', () => {
  const viewports = [
    { ...CONTENT.viewports[0], reveal: 'sequence' },
    { ...CONTENT.viewports[0], name: 'still' },
    { name: 'tour', mode: 'walkthrough', steps: [{ at: 1, text: 'It opens' }], sides: [{ capture: 'after.mp4' }] },
  ];
  const content = with_({ viewports, synthesis: { points: ['One', 'Two'] } });
  const project = (theme: Bag): Bag => ({ evidence: { theme } });
  const SHELLS = ['evidence', 'evidence-dark', 'evidence-house'] as const;

  it.each(SHELLS)('draws every section on the same picture (%s)', (id) => {
    const out = expanded(content, project({ backdrop: 'pictures/dusk.png' }), id);

    expect(out.sections.length).toBeGreaterThan(5);

    for (const entry of out.sections) {
      expect(entry, entry.name).toMatchObject({
        type: 'image_background',
        options: { pictureUrl: 'pictures/dusk.png' },
      });
      expect(entry.options, entry.name).not.toHaveProperty('backgroundColor');
      // A camera on one section would move the picture the next one shows still.
      expect(entry, entry.name).not.toHaveProperty('camera');
      expect(entry.inputs.map((input: Bag) => input.name)).not.toContain('glow');
    }

    expect(new TemplateValidator().validateTemplate(out).errors ?? []).toEqual([]);
  });

  it.each(SHELLS)('changes nothing when it is null (%s)', (id) => {
    const plain = expanded(content, undefined, id);

    expect(expanded(content, project({ backdrop: null }), id)).toEqual(plain);
    expect(JSON.stringify(plain.sections)).not.toContain('image_background');
  });

  it.each(['kinetic', 'flat', 'document', 'slate'])('keeps %s cards on the picture', (style) => {
    const out = expanded(content, { evidence: { theme: { backdrop: 'pictures/dusk.png' }, cards: { style } } });
    const cards = out.sections.filter((entry: Bag) => /^evidence_(intro|outro)$/.test(entry.name));

    expect(cards.map((entry: Bag) => entry.type)).toEqual(['image_background', 'image_background']);
    expect(JSON.stringify(cards)).not.toContain(
      'width: 1280px; height: 720px; padding: 56px 76px; background-color: #'
    );
  });
});

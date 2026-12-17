import { describe, expect, it } from 'vitest';
import { TemplateValidator, expandSectionsSafe } from 'ffmpeg-video-composer';
import { APP_PARTIALS } from '../src/partials';

// What the two evidence partials expand into, through the engine's public entry. Their fit in each frame,
// their filters and a real render are checked in the engine (ffmpeg-video-composer/tests/evidence-partials.test.ts).

type Bag = Record<string, any>;

interface Use {
  variables?: Bag;
  variant?: string;
  orientation?: 'landscape' | 'portrait';
}

function shell(ref: string, { variables = {}, variant, orientation = 'landscape' }: Use = {}): Bag {
  return {
    partials: APP_PARTIALS,
    global: { orientation, musicEnabled: false, fps: 30 },
    sections: [{ type: 'partial', ref, prefix: 'e_', ...(variant && { variant }), variables }],
  };
}

function expanded(ref: string, use: Use = {}): Bag[] {
  const result = expandSectionsSafe(shell(ref, use));

  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return (result.data as Bag).sections;
}

const refusal = (ref: string, variables: Bag): Bag => {
  const result = expandSectionsSafe(shell(ref, { variables }));

  if (result.ok) throw new Error('expected the expansion to be refused');

  return result.error;
};

// The per-capture data a ref gives: the partial itself frames nothing and calls nothing out.
const SHOWN: Bag = {
  beforeRect: [40, 40, 320, 160],
  afterRect: [40, 40, 320, 160],
  beforeCalloutText: 'Look here',
  afterCalloutText: 'Look here',
};
const bare = (variables: Bag = {}, variant?: string): Bag => expanded('evidence-comparison', { variables, variant })[0];
const comparison = (variables: Bag = {}, variant?: string): Bag => bare({ ...SHOWN, ...variables }, variant);
const cards = (variables: Bag = {}, variant?: string): Bag[] => expanded('evidence-cards', { variables, variant });
const layer = (section: Bag, name: string): Bag => section.inputs.find((input: Bag) => input.name === name);
const names = (section: Bag): string[] => section.inputs.map((input: Bag) => input.name);

/** Every html layer of the sections: no placeholder left, and no element left empty but a rule. */
function expectCleanMarkup(sections: Bag[]): void {
  const layers = sections.flatMap((section) => section.inputs as Bag[]).filter((input) => input.type === 'html');

  expect(layers.length).toBeGreaterThan(0);

  for (const { html, css } of layers) {
    expect(`${html}${css}`).not.toContain('{{');
    expect(html.replaceAll('<div class="rule"></div>', '')).not.toMatch(/<(\w+)[^>]*>\s*<\/\1>/);
  }
}

const COPY: Bag = {
  beforeTitle: 'A link nobody sees',
  afterTitle: 'One obvious button',
  beforeDescription: 'Add to cart is small grey text under the product copy. A click only bumps a quiet counter.',
  afterDescription: 'A primary button where the eye already is. It confirms in place and opens the cart.',
  beforeCalloutText: 'Only the count moves',
  afterCalloutText: 'The cart opens',
  beforeChip: 'A faint link, no feedback',
  afterChip: 'One button, then the cart',
};

const ALL_LAYERS = [
  'header_icon',
  'header',
  'before_text',
  'after_text',
  'before_callout',
  'after_callout',
  'before_pill',
  'after_pill',
];
const PILLS = ['before_pill', 'after_pill'];

describe('evidence partials', () => {
  it('both partials are registered, escape their values and carry a portrait variant', () => {
    const byId = Object.fromEntries(APP_PARTIALS.map((partial) => [partial.id, partial]));

    expect(byId['evidence-comparison']).toMatchObject({ escape: true });
    expect(byId['evidence-cards']).toMatchObject({ escape: true });
    expect(Object.keys(byId['evidence-comparison'].variants ?? {})).toEqual([
      'landscapeCaptures',
      'portrait',
      'portraitCaptures',
      'landscapeCapturesHouse',
      'portraitCapturesHouse',
    ]);
    // The house variants only place the header for the house look; portrait captures keep their frame.
    expect(byId['evidence-comparison'].variants?.portraitCapturesHouse).toEqual(
      byId['evidence-comparison'].variants?.portraitCaptures
    );
    expect(byId['evidence-comparison'].variants?.landscapeCapturesHouse).toEqual({
      headerPosition: '76:28',
      headerTop: 28,
      headerReach: 1224,
      iconPosition: '32:32',
    });
    expect(Object.keys(byId['evidence-cards'].variants ?? {})).toEqual(['portrait']);
  });

  it.each<[string, Use]>([
    ['landscape', {}],
    ['portrait', { orientation: 'portrait', variant: 'portrait' }],
  ])('expands and validates in %s with the example variables', (_name, use) => {
    const validator = new TemplateValidator();
    const ref = (id: string, prefix: string, variables: Bag): Bag => ({
      type: 'partial',
      ref: id,
      prefix,
      ...(use.variant && { variant: use.variant }),
      variables,
    });
    const template = {
      ...shell('evidence-comparison', use),
      sections: [
        ref('evidence-cards', 'a_', { outro: false }),
        ref('evidence-comparison', 'c_', COPY),
        ref('evidence-cards', 'z_', { intro: false }),
      ],
    };
    const result = validator.validateTemplate(template as never);

    expect(result.success, validator.getValidationSummary(result)).toBe(true);
  });

  it('expands with its defaults into clean markup', () => {
    const section = comparison();

    expect(names(section)).toEqual(ALL_LAYERS);
    expect(section.graphics).toHaveLength(2);
    expectCleanMarkup([section, ...cards()]);
  });
});

describe('evidence comparison: one variable per feature', () => {
  it('hold null alone switches off the hold, its cue, the highlights and the callouts', () => {
    const section = comparison({ hold: null });

    expect(section.layout).not.toHaveProperty('hold');
    expect(section.cues).toEqual({});
    expect(section.graphics).toEqual([]);
    expect(names(section)).toEqual(['header_icon', 'header', 'before_text', 'after_text', ...PILLS]);
    expect(JSON.stringify(section)).not.toContain('cue:hold');

    const validator = new TemplateValidator();
    const result = validator.validateTemplate(shell('evidence-comparison', { variables: { hold: null } }) as never);

    expect(result.success, validator.getValidationSummary(result)).toBe(true);
  });

  it('frames and calls out nothing until a ref gives the rects and the texts', () => {
    const section = bare();

    expect(section.graphics).toEqual([]);
    expect(names(section)).toEqual(['header_icon', 'header', 'before_text', 'after_text', ...PILLS]);
    expect(section.layout.hold).toEqual({ at: 1.7, for: 2.4 });
  });

  it('builds the hold, the zoom, the slow passage and the spotlight from one knob each', () => {
    const section = bare({
      holdAt: 2,
      holdFor: 3,
      focusRect: [1, 2, 30, 40],
      focusRamp: 0.4,
      slowmoAt: 1,
      slowmoSpan: 0.5,
      spotlightRect: [5, 6, 70, 80],
      spotlightDim: 0.6,
    });

    expect(section.cues).toEqual({ hold: 2, 'hold-end': 5 });
    expect(section.layout).toMatchObject({
      hold: { at: 2, for: 3 },
      focus: { rect: [1, 2, 30, 40], ramp: 0.4 },
      slowmo: { at: 1, span: 0.5, factor: 0.5 },
      spotlight: { rect: [5, 6, 70, 80], dim: 0.6 },
    });
    expect(section.layout.focus).not.toHaveProperty('scale');

    const off = bare({
      holdFor: null,
      focusRect: [1, 2, 30, 40],
      zoom: false,
      spotlightRect: [1, 2, 3, 4],
      dim: false,
    });

    for (const key of ['hold', 'focus', 'slowmo', 'spotlight']) expect(off.layout, key).not.toHaveProperty(key);
    expect(off.cues).toEqual({});
  });

  it('hides the badges, the chips, the ticket or the viewport name with one switch each', () => {
    const section = comparison({ badges: false, showTicket: false, showViewport: false });
    const [intro] = cards({ outro: false, chips: false });

    expect(PILLS.map((name) => layer(section, name).html)).toEqual([
      '<div class="pl"><span class="ch">Merge base</span></div>',
      '<div class="pl"><span class="ch">This branch</span></div>',
    ]);
    expect(layer(section, 'header').html).toBe('<div class="h"><span class="p">PRODUCT</span></div>');
    expect(layer(intro, 'card').html).toContain('<span class="badge before">BEFORE</span></div>');
    expect(layer(intro, 'card').html).not.toContain('class="copy"');
  });

  it('names its section from a variable, so a ref can name each copy itself', () => {
    expect(expanded('evidence-comparison', { variables: { sectionName: 'desktop' } })[0].name).toBe('e_desktop');
    expect(expanded('evidence-comparison', { variables: { sectionName: '' } })[0].name).toBe('e_');
  });

  it('omits focus, slowmo and spotlight until a ref gives them', () => {
    const bare = comparison();

    for (const key of ['focus', 'slowmo', 'spotlight']) expect(bare.layout, key).not.toHaveProperty(key);

    const full = comparison({
      focus: { rect: [1, 2, 30, 40] },
      slowmo: { at: 1, span: 0.5, factor: 0.5 },
      spotlight: { pane: 1, rect: [1, 2, 30, 40] },
    });

    expect(full.layout).toMatchObject({
      hold: { at: 1.7, for: 2.4 },
      focus: { rect: [1, 2, 30, 40] },
      slowmo: { at: 1, span: 0.5, factor: 0.5 },
      spotlight: { pane: 1, rect: [1, 2, 30, 40] },
    });
  });

  it.each<[string, Bag, string[], number]>([
    ['highlight', { highlight: false }, ALL_LAYERS, 0],
    ['callout', { callout: false }, [...ALL_LAYERS.slice(0, 4), ...PILLS], 2],
    ['header', { header: false }, ALL_LAYERS.slice(2), 2],
    ['text', { text: false }, ['header_icon', 'header', 'before_callout', 'after_callout', ...PILLS], 2],
  ])('%s false switches the whole feature off', (_name, variables, layers, frames) => {
    const section = comparison(variables);

    expect(names(section)).toEqual(layers);
    expect(section.graphics).toHaveLength(frames);
  });

  it('switches one side off with its own variable', () => {
    const section = comparison({ beforeRect: null, afterCalloutText: null, icon: null });

    expect(section.graphics.map((graphic: Bag) => graphic.target)).toEqual(['pane:1']);
    expect(names(section)).toEqual(['header', 'before_text', 'after_text', 'before_callout', ...PILLS]);
  });

  it('removes a header item, a title or a description with its element', () => {
    const section = comparison({ ticket: null, viewportName: null, beforeDescription: null, afterTitle: null });

    expect(layer(section, 'header').html).toBe('<div class="h"><span class="p">PRODUCT</span></div>');
    expect(layer(section, 'before_text').html).toBe('<div class="t"><p class="title">What it did</p></div>');
    expect(layer(section, 'after_text').html).toBe(
      '<div class="t"><p class="desc">The behaviour on this branch.</p></div>'
    );
    expectCleanMarkup([section]);
  });

  it('removes a badge or a chip from its pane', () => {
    const section = comparison({ beforeBadge: null, afterChip: null });

    expect(layer(section, 'before_pill').html).toBe('<div class="pl"><span class="ch">Merge base</span></div>');
    expect(layer(section, 'after_pill').html).toBe('<div class="pl"><span class="b after">AFTER</span></div>');
  });
});

describe('evidence comparison: every choice is a variable', () => {
  it('times the highlight and the callout from the hold', () => {
    const section = comparison({ hold: { at: 2.5, for: 3 }, highlightDelay: 0.3, calloutFade: 0.4 });

    expect(section.cues).toEqual({ hold: 2.5, 'hold-end': 5.5 });
    expect(section.layout.hold).toEqual({ at: 2.5, for: 3 });
    expect(section.graphics[0]).toMatchObject({ at: 'cue:hold + 0.3', until: 'cue:hold + 3' });
    expect(layer(section, 'before_callout').options.animate.opacity.map((key: Bag) => key.t)).toEqual([
      'cue:hold - 0.4',
      'cue:hold',
      'cue:hold + 3',
      '+0.4',
    ]);
  });

  it('takes the layout, the labels and the highlight from variables', () => {
    const section = comparison({
      surface: '#101010',
      letterbox: '#202020',
      before: '#ff0000',
      paneRadius: 20,
      padding: 40,
      gap: 24,
      pane: [300, 600],
      fit: 'cover',
      muteSection: false,
      labelSize: 22,
      highlightThickness: 6,
      highlightRadius: 2,
      highlightClearance: 4,
      highlightTrace: 'sides',
      highlightContrast: 'none',
      beforeHighlightColor: '#00ff00',
    });

    expect(section.options).toMatchObject({ backgroundColor: '#101010', muteSection: false });
    expect(section.layout.geometry).toMatchObject({ padding: 40, gap: 24, pane: [300, 600], letterbox: '#202020' });
    expect(section.layout.panes[0]).toMatchObject({ radius: 20, accent: '#ff0000', fit: 'cover' });
    expect(section.layout.labels.size).toBe(22);
    expect(section.graphics[0]).toMatchObject({
      thickness: 6,
      radius: 2,
      clearance: 4,
      trace: 'sides',
      contrast: 'none',
      color: '#00ff00',
      target: 'pane:0',
    });
  });

  it('carries highlight.paneInset to the frame of each side, 0 by default', () => {
    expect(comparison({}).graphics.map((g: Bag) => g.paneInset)).toEqual([0, 0]);
    expect(comparison({ highlightPaneInset: -6 }).graphics.map((g: Bag) => g.paneInset)).toEqual([-6, -6]);
  });

  it('takes the type, the callout and the header look from variables', () => {
    const section = comparison({
      displayFont: 'Anton',
      titleWeight: 700,
      titleSpacing: 1,
      descWeight: 300,
      descMargin: 12,
      descLines: 2,
      calloutLines: 2,
      calloutRadius: 16,
      calloutWeight: 700,
      calloutInk: '#ffffff',
      beforeCalloutColor: '#aa0000',
      productWeight: 600,
      productSpacing: 2,
      metaWeight: 500,
      metaSpacing: 1,
      headerGap: 12,
      icon: 'pictures/mark.png',
      iconSize: 48,
    });
    const text = layer(section, 'before_text').css;
    const callout = layer(section, 'after_callout').css;
    const header = layer(section, 'header').css;

    expect(text).toContain('font: 700 24px Anton');
    expect(text).toContain('letter-spacing: 1px');
    expect(text).toContain('.desc { margin: 12px 0 0; font: 300 20px Rubik');
    expect(text).toContain('line-clamp: 2 }');
    expect(callout).toContain('border-radius: 16px; color: #ffffff; font: 700 16px Rubik; line-clamp: 2');
    expect(callout).toContain('.before { background-color: #aa0000 }');
    expect(header).toContain('gap: 12px');
    expect(header).toContain('.p { font: 600 22px Anton; letter-spacing: 2px');
    expect(header).toContain('.k { font: 500 16px Roboto Mono; letter-spacing: 1px');
    expect(layer(section, 'header_icon')).toMatchObject({ url: 'pictures/mark.png', options: { scale: '48:-1' } });
  });

  const wrapStyles = (variables: Bag, orientation: 'landscape' | 'portrait', variant?: string): string =>
    expanded('evidence-comparison', { variables: { ...SHOWN, ...variables }, orientation, variant })[0]
      .inputs.filter((input: Bag) => input.name.startsWith('before_'))
      .map((input: Bag) => input.css ?? '')
      .join(' ');
  const LAYOUTS: Array<[string, Bag, 'landscape' | 'portrait', string | undefined]> = [
    ['default', {}, 'landscape', undefined],
    ['row', { labelPosition: 'row' }, 'landscape', undefined],
    ['caption', { labelPosition: 'caption' }, 'landscape', undefined],
    ['column', { labelPosition: 'column' }, 'portrait', 'portraitCaptures'],
  ];
  const count = (text: string, part: string): number => text.split(part).length - 1;

  describe('the label badge style (labels.badgeStyle)', () => {
    const PLACES: Array<[string, Bag, 'landscape' | 'portrait', string | undefined]> = [
      ['row', { labelPosition: 'row' }, 'landscape', undefined],
      ['column', { labelPosition: 'column' }, 'portrait', 'portraitCaptures'],
    ];
    const badge = (variables: Bag, orientation: 'landscape' | 'portrait', variant?: string): Bag => {
      const input = expanded('evidence-comparison', { variables: { ...SHOWN, ...variables }, orientation, variant })[0]
        .inputs.filter((entry: Bag) => entry.name.startsWith('before_') && entry.type === 'html')
        .find((entry: Bag) => String(entry.html).includes('BEFORE'));

      return input as Bag;
    };

    it.each(PLACES)('%s: solid, named or left out, keeps the square accent block', (_, vars, orientation, variant) => {
      const plain = badge(vars, orientation, variant);
      const solid = badge({ ...vars, badgeStyle: 'solid' }, orientation, variant);

      expect(solid).toEqual(plain);
      expect(plain.html).toContain('<span class="b before">BEFORE</span>');
      expect(plain.css).toContain('width: 96px');
      expect(plain.css).not.toContain('999px');
      expect(plain.css).not.toContain('letter-spacing: 0.08em');
    });

    it.each(PLACES)(
      '%s: tint draws a pill with a tinted fill, a hairline and a dot',
      (_, vars, orientation, variant) => {
        const tint = badge({ ...vars, badgeStyle: 'tint' }, orientation, variant);

        expect(tint.html).toContain('<i class="dot db"></i><span class="bt">BEFORE</span>');
        expect(tint.css).toContain('border-radius: 999px');
        expect(tint.css).toContain('letter-spacing: 0.08em');
        expect(tint.css).toContain('font-weight: 600');
        expect(tint.css).toContain('text-transform: uppercase');
        expect(tint.css).toContain('min-width: 96px');
        expect(tint.css).toContain('padding: 0 14px');
        // Html colours take no @alpha: the tint and the hairline are full accent layers at 8 % and 22 % opacity.
        expect(tint.css).toContain('.bf { position: absolute');
        expect(tint.css).toContain('opacity: 0.08');
        expect(tint.css).toContain('border-width: 1px; border-style: solid; opacity: 0.22');
        expect(tint.css).not.toContain('@0');
        expect(tint.css).toContain('.bt { font-size: 0.8em }');
        expect(tint.css).toContain('.dot { width: 7px; height: 7px; border-radius: 999px');
      }
    );

    it.each(PLACES)('%s: badgeRadius overrides the radius of either style', (_, vars, orientation, variant) => {
      const tint = badge({ ...vars, badgeStyle: 'tint', badgeRadius: 6 }, orientation, variant);
      const solid = badge({ ...vars, badgeRadius: 6 }, orientation, variant);

      expect(tint.css).toContain('border-radius: 6px');
      expect(tint.css).not.toMatch(/\.b \{[^}]*999px/);
      expect(solid.css).toContain('border-radius: 6px');
      expect(solid.html).not.toContain('dot');
    });
  });

  it('keeps each place as it is today when text.wrap is left out', () => {
    const row = wrapStyles({ labelPosition: 'row' }, 'landscape');
    const column = wrapStyles({ labelPosition: 'column' }, 'portrait', 'portraitCaptures');

    expect(count(row, 'text-wrap: balance')).toBe(1);
    expect(count(column, 'text-wrap: balance')).toBe(1);
    expect(wrapStyles({}, 'landscape')).not.toContain('text-wrap');
    expect(wrapStyles({ labelPosition: 'caption' }, 'landscape')).not.toContain('text-wrap');
  });

  it.each(['balance', 'wrap'])('text.wrap %s reaches every title and description of each layout', (mode) => {
    const other = mode === 'wrap' ? 'balance' : 'wrap';
    const expected: Record<string, number> = { default: 2, row: 2, caption: 2, column: 2 };

    for (const [name, variables, orientation, variant] of LAYOUTS) {
      const css = wrapStyles({ ...variables, textWrap: mode }, orientation, variant);

      expect(count(css, `text-wrap: ${mode}`), name).toBe(expected[name]);
      expect(css, name).not.toContain(`text-wrap: ${other}`);
    }
  });

  it('never lets a value outside the two modes reach a stylesheet', () => {
    const css = wrapStyles({ labelPosition: 'row', textWrap: 'balance } body { display: none' }, 'landscape');

    expect(css).not.toContain('display: none');
    expect(css).toContain('text-wrap: balance');
  });

  it('shares one stylesheet between the two sides and takes its colours from the theme', () => {
    const section = comparison();

    expect(layer(section, 'before_text').css).toBe(layer(section, 'after_text').css);
    expect(layer(section, 'before_callout').css).toBe(layer(section, 'after_callout').css);
    expect(layer(section, 'before_callout').css).toContain('color: $color.bg');
    expect(layer(section, 'before_callout').css).toContain('.before { background-color: $color.accent }');
    expect(section.layout.panes.map((pane: Bag) => pane.accent)).toEqual(['$color.accent', '$color.brand']);
    expect(section.graphics.map((graphic: Bag) => graphic.color)).toEqual(['$color.accent', '$color.brand']);
    expect(section.options.backgroundColor).toBe('$color.bg');
  });

  it('draws the badge text and the callouts in onAccent, before and after unless the ref names their own', () => {
    const themed = comparison({ onAccent: '#123456', before: '#aa0000', after: '#00aa00' });
    const callout = layer(themed, 'before_callout').css;

    expect(themed.layout.labels.color).toBe('#123456');
    expect(callout).toContain('color: #123456;');
    expect(callout).toContain('.before { background-color: #aa0000 } .after { background-color: #00aa00 }');

    const own = comparison({ onAccent: '#123456', before: '#aa0000', labelInk: '#ffffff', calloutInk: '#eeeeee' });

    expect(own.layout.labels.color).toBe('#ffffff');
    expect(layer(own, 'before_callout').css).toContain('color: #eeeeee;');
    expect(layer(own, 'before_callout').css).toContain('.before { background-color: #aa0000 }');
  });

  it('lays the portrait variant over the defaults, under the variables of the ref', () => {
    const section = comparison({ titleLines: 3 }, 'portrait');

    expect(section.layout).toMatchObject({ orientation: 'portrait', geometry: { top: 168, pane: [312, 676] } });
    expect(layer(section, 'after_text')).toMatchObject({ width: 312, options: { position: '376:868' } });
    expect(layer(section, 'after_text').css).toContain('line-clamp: 3');
  });
});

describe('evidence partials: copy is untrusted', () => {
  it('escapes markup and placeholders written into the html layers', () => {
    const section = comparison({ beforeTitle: 'Tom & <b>Jerry</b>', beforeCalloutText: 'a < {{ x }}' });
    const [intro] = cards({ headline: '<script>x</script>', outro: false });

    expect(layer(section, 'before_text').html).toContain('Tom &amp; &lt;b&gt;Jerry&lt;/b&gt;');
    expect(layer(section, 'before_callout').html).toContain('a &lt; &#123;&#123; x &#125;&#125;');
    expect(intro.inputs[0].html).toContain('&lt;script&gt;x&lt;/script&gt;');
  });

  it('escapes the copy of the pane pill, an html layer like the rest', () => {
    expect(layer(comparison({ beforeBadge: "100% 'ok' <b>" }), 'before_pill').html).toContain(
      '<span class="b before">100% &#39;ok&#39; &lt;b&gt;</span>'
    );
  });

  it.each<[string, string, Bag]>([
    ['evidence-comparison', 'ink', { ink: 'red } .t { background: url(http://x/y)' }],
    ['evidence-comparison', 'bodyFont', { bodyFont: 'Rubik; color: red' }],
    ['evidence-comparison', 'styles', { styles: { text: '.t { color: red }', callout: '', header: '' } }],
    ['evidence-cards', 'card', { card: '#fff; background: url(x)' }],
  ])('%s refuses a value of %s that would rewrite the css', (ref, name, variables) => {
    const error = refusal(ref, variables);

    expect(error.code).toBe('partial_variable_unsafe');
    expect(error.message).toContain(`"${name}"`);
  });

  it('refuses markup handed in as a layer', () => {
    const section = comparison({ headerText: { name: 'header', type: 'html', html: '<img src="x">' } });

    expect(layer(section, 'header').html).toBe('&lt;img src=&quot;x&quot;&gt;');
  });
});

describe('evidence cards', () => {
  const sectionNames = (variables: Bag): string[] => cards(variables).map((section) => section.name);

  it('leaves the intro or the outro out, so one ref opens and another closes', () => {
    expect(sectionNames({})).toEqual(['e_evidence_intro', 'e_evidence_outro']);
    expect(sectionNames({ outro: false })).toEqual(['e_evidence_intro']);
    expect(sectionNames({ intro: null })).toEqual(['e_evidence_outro']);
    expect(sectionNames({ intro: false, outro: false })).toEqual([]);
  });

  it('defaults to the four seconds of the intro and the 3.4 of the outro', () => {
    const [intro, outro] = cards();

    expect([intro.options.duration, outro.options.duration]).toEqual([4, 3.4]);
  });

  it('writes the whole card by default', () => {
    const [intro, outro] = cards();

    expect(intro.inputs[0].html).toBe(
      '<div class="card"><div class="top"><span class="kind">EVIDENCE</span><span class="ticket">TICKET-123</span></div><div class="rule"></div><p class="headline">WHAT CHANGED</p><p class="summary">One line on what this change does for the user</p><div class="rule"></div><div class="rows"><div class="row"><span class="badge before">BEFORE</span><span class="copy">Merge base</span></div><div class="row"><span class="badge after">AFTER</span><span class="copy">This branch</span></div></div></div>'
    );
    expect(outro.inputs[0].html).toBe(
      '<div class="card"><div class="top"><span class="kind">EVIDENCE</span><span class="ticket">TICKET-123</span></div><div class="rule"></div><p class="headline">REVIEW THE CHANGE</p><p class="subtitle">Where to look first</p><div class="rule"></div><p class="signature">Made with LeClap</p></div>'
    );
    expect(intro.inputs[0].css).toBe(outro.inputs[0].css);
  });

  it.each<[string, Bag, string]>([
    [
      'the kind and ticket line',
      { kindLine: false, rows: false, summary: null },
      '<div class="card"><p class="headline">WHAT CHANGED</p></div>',
    ],
    [
      'one row, a badge and a chip',
      { kindLine: false, headline: null, summary: null, beforeRow: false, afterBadge: null },
      '<div class="card"><div class="rule"></div><div class="rows"><div class="row"><span class="copy">This branch</span></div></div></div>',
    ],
    [
      'the ticket',
      { ticket: null, headline: null, summary: null, rows: false },
      '<div class="card"><div class="top"><span class="kind">EVIDENCE</span></div><div class="rule"></div></div>',
    ],
  ])('removes %s with its element', (_name, variables, html) => {
    const [intro] = cards({ ...variables, outro: false });

    expect(intro.inputs[0].html).toBe(html);
  });

  it('pushes the intro card in slowly and leaves the outro card still, so its mark never zooms', () => {
    const [intro, outro] = cards();

    expect(intro.camera).toEqual({ preset: 'push-in', amount: 0.04 });
    expect(outro).not.toHaveProperty('camera');
  });

  it.each(['card', 'kinetic', 'flat', 'document', 'slate'])('the %s style ends on an outro with no camera', (style) => {
    const outro = cards({ cardStyle: style, intro: false }).find((entry) =>
      String(entry.name).endsWith('evidence_outro')
    );

    expect(outro).toBeDefined();
    expect(outro).not.toHaveProperty('camera');
    expect(outro?.options).not.toHaveProperty('zoom');
  });

  describe('the legend badge style (labels.badgeStyle)', () => {
    const STYLES = ['card', 'kinetic', 'flat', 'document'];
    const introOf = (variables: Bag): Bag[] => cards({ outro: false, ...variables });
    const badgeLayers = (variables: Bag): Bag[] =>
      introOf(variables)
        .flatMap((section) => section.inputs as Bag[])
        .filter((input) => input.type === 'html' && String(input.html).includes('badge'));

    it.each(STYLES)('%s: solid is identical to leaving the key out', (style) => {
      expect(introOf({ cardStyle: style, badgeStyle: 'solid' })).toEqual(introOf({ cardStyle: style }));
    });

    it.each(STYLES)('%s: tint draws a pill with a tinted fill, a hairline and a dot', (style) => {
      const layers = badgeLayers({ cardStyle: style, badgeStyle: 'tint' });
      const html = layers.map((layer) => layer.html).join('');
      const css = layers.map((layer) => layer.css).join('');

      expect(layers.length).toBeGreaterThan(0);
      expect(html).toContain(
        '<i class="bf db"></i><i class="bo db"></i><i class="dot db"></i><span class="bt">BEFORE</span>'
      );
      expect(html).toContain(
        '<i class="bf da"></i><i class="bo da"></i><i class="dot da"></i><span class="bt">AFTER</span>'
      );
      expect(css).toContain('border-radius: 999px');
      expect(css).toContain('font-weight: 600');
      expect(css).toContain('text-transform: uppercase');
      expect(css).toContain('opacity: 0.08');
      expect(css).toContain('border-width: 1px; border-style: solid; opacity: 0.22');
      expect(css).toContain('.dot { width: 7px; height: 7px');
      expect(css).not.toContain('@0');
    });

    it.each(STYLES)('%s: badgeRadius overrides the pill radius', (style) => {
      const css = badgeLayers({ cardStyle: style, badgeStyle: 'tint', tintRadius: 6 })
        .map((layer) => layer.css)
        .join('');

      expect(css).toContain('border-radius: 6px');
    });

    it('slate draws no legend, so tint changes nothing', () => {
      expect(introOf({ cardStyle: 'slate', badgeStyle: 'tint' })).toEqual(introOf({ cardStyle: 'slate' }));
    });
  });

  it('removes the signature with its rule', () => {
    const [outro] = cards({ intro: false, signature: null, kindLine: false });

    expect(outro.inputs[0].html).toBe(
      '<div class="card"><p class="headline">REVIEW THE CHANGE</p><p class="subtitle">Where to look first</p></div>'
    );
  });

  it('takes the durations, the motion and the look from variables', () => {
    const [intro, outro] = cards({
      introDuration: 5,
      outroDuration: 2,
      muteSection: false,
      cardMotion: null,
      cardCamera: null,
      card: '#222222',
      before: '#ff0000',
      cardBorder: 4,
      ruleHeight: 1,
      cardRadius: 0,
      kindSpacing: 5,
      headlineWeight: 700,
      headlineSpacing: 2,
      summaryWeight: 300,
      metaWeight: 500,
      badgeRadius: 18,
      badgeSpacing: 0,
      badgeWeight: 600,
      chipLines: 2,
      signatureAlign: 'flex-start',
      signature: 'Checked by the team',
    });
    const css = intro.inputs[0].css as string;

    expect(intro.options).toMatchObject({ duration: 5, muteSection: false });
    expect(outro.options.duration).toBe(2);
    expect(intro.inputs[0].options).not.toHaveProperty('motion');
    expect(intro).not.toHaveProperty('camera');
    expect(css).toContain('background-color: #222222; border: 4px solid #323337; border-radius: 0px');
    expect(css).toContain('.rule { height: 1px');
    expect(css).toContain('letter-spacing: 5px');
    expect(css).toContain('.headline { margin: 0; font: 700 64px Oswald; line-height: 72px; letter-spacing: 2px');
    expect(css).toContain('.summary { margin: 0; font: 300 24px Rubik');
    expect(css).toContain('border-radius: 18px; font: 600 20px Oswald; letter-spacing: 0px');
    expect(css).toContain('.before { background-color: #ff0000 }');
    expect(css).toContain('line-clamp: 2; color: $color.muted');
    expect(css).toContain('align-self: flex-start');
    expect(outro.inputs[0].html).toContain('<p class="signature">Checked by the team</p>');
  });

  it('lays the card out for a portrait frame with the portrait variant', () => {
    const [intro] = cards({}, 'portrait');

    expect(intro.inputs[0]).toMatchObject({ width: 640, height: 560, options: { position: '40:360' } });
    expect(intro.inputs[0].css).toContain('.rows { display: flex; flex-direction: column');
  });
});

describe('fallbackFont', () => {
  const stacks = (sections: Bag[]): string[] =>
    sections
      .flatMap((section) => section.inputs as Bag[])
      .filter((input) => input.type === 'html')
      .flatMap((input) => [...`${input.html}${input.css}`.matchAll(/font(?:-family)?:[^;}]*/g)].map((m) => m[0]))
      .filter((declaration) => /Oswald|Rubik|Roboto Mono|Noto/.test(declaration));

  it('appends the fallback family to every font stack of the comparison and card layers', () => {
    const found = [
      ...stacks([comparison({ fallbackFont: 'Noto Sans', beforeTitle: 'A', afterTitle: 'B', ticket: 'T-1' })]),
      ...stacks(cards({ fallbackFont: 'Noto Sans', ticket: 'T-1', headline: 'H', summary: 'S' })),
    ];

    expect(found.length).toBeGreaterThan(0);
    expect(found.every((stack) => stack.trimEnd().endsWith(', "Noto Sans"'))).toBe(true);
  });

  it('adds nothing without a fallback', () => {
    const joined = JSON.stringify([comparison(), ...cards()]);

    expect(joined).not.toContain('Noto');
    expect(joined).not.toMatch(/(Oswald|Rubik|Roboto Mono), \}/);
  });

  it('refuses a family that would inject css', () => {
    for (const value of ['Rubik; color: red', 'Rubik /*', 'url(x)', 'Rubik"} body{', 'Rubik\\']) {
      expect(refusal('evidence-cards', { fallbackFont: value }), value).toBeDefined();
    }
  });
});

// The default placement (`labelPosition: pane`): the BEFORE / AFTER pill and its chip above each pane are an html
// layer, as the row, column and caption badges are, so they take the same looks (solid, tint, badgeRadius), sizes,
// colours and fallback font. The comparison layout gets no `label` or `chip`, so it draws no drawtext pill.
describe('evidence comparison: the pane pill and chip are html', () => {
  const pill = (section: Bag, side: 'before' | 'after'): Bag => layer(section, `${side}_pill`);
  const view = (variables: Bag, variant?: string): Bag =>
    expanded('evidence-comparison', {
      variables: { ...SHOWN, ...variables },
      variant,
      orientation: variant === 'portrait' ? 'portrait' : 'landscape',
    })[0];
  const VIEWS: Array<[string, string | undefined, string[], number]> = [
    ['landscape', undefined, ['32:100', '656:100'], 592],
    ['portrait', 'portrait', ['32:116', '376:116'], 312],
  ];

  it.each(VIEWS)('%s: no label or chip reaches the layout panes', (_, variant) => {
    const section = view({}, variant);

    for (const pane of section.layout.panes) {
      expect(pane).not.toHaveProperty('label');
      expect(pane).not.toHaveProperty('chip');
    }
  });

  it.each(VIEWS)('%s: a pill and its chip sit 16 px above each pane, as wide as it', (_, variant, at, width) => {
    const section = view({}, variant);

    expect([pill(section, 'before'), pill(section, 'after')].map((found) => found.options.position)).toEqual(at);
    expect(pill(section, 'before')).toMatchObject({ type: 'html', width, height: 36 });
    expect(pill(section, 'before').html).toBe(
      '<div class="pl"><span class="b before">BEFORE</span><span class="ch">Merge base</span></div>'
    );
    expect(pill(section, 'after').html).toBe(
      '<div class="pl"><span class="b after">AFTER</span><span class="ch">This branch</span></div>'
    );
  });

  it.each(VIEWS)('%s: solid is the accent block in the label font and ink', (_, variant) => {
    const section = view(
      { before: '#aa0000', after: '#00aa00', labelInk: '#ffffff', chipInk: '#eeeeee', labelSize: 22, chipSize: 18 },
      variant
    );
    const { css } = pill(section, 'before');

    expect(css).toContain('min-width: 96px; height: 36px; padding: 0 14px; border-radius: 0px');
    expect(css).toContain('font: 400 22px rubik; color: #ffffff');
    expect(css).toContain('.before { background-color: #aa0000 } .after { background-color: #00aa00 }');
    expect(css).toContain('.ch { font: 400 18px rubik; color: #eeeeee');
    expect(css).not.toContain('999px');
    expect(css).not.toContain('@');
    expect(css).toContain('.pl { display: flex; align-items: baseline;');
    expect(css).not.toContain('.pl { align-items: center }');
  });

  it.each(VIEWS)('%s: tint is the quiet pill with its dot, as the row badge draws it', (_, variant) => {
    const section = view({ badgeStyle: 'tint' }, variant);
    const { html, css } = pill(section, 'before');

    expect(html).toContain(
      '<span class="b before"><i class="bf db"></i><i class="bo db"></i><i class="dot db"></i><span class="bt">BEFORE</span></span>'
    );
    expect(css).toContain('border-radius: 999px');
    expect(css).toContain('opacity: 0.08');
    expect(css).toContain('opacity: 0.22');
    expect(css).toContain('.pl .b { min-width: 96px }');
    // Its label is 0.8 of labels.size: a shared baseline would push the pill down, so the chip is centred on it.
    expect(css).toContain('.pl { align-items: center }');
  });

  it.each(VIEWS)('%s: badgeRadius rounds either style', (_, variant) => {
    for (const style of ['solid', 'tint']) {
      const { css } = pill(view({ badgeStyle: style, badgeRadius: 10 }, variant), 'after');

      expect(css, style).toContain('border-radius: 10px');
      expect(css, style).not.toMatch(/\.b \{[^}]*999px/);
    }
  });

  it('sets the pill and the chip in the fallback font too', () => {
    const { css } = pill(comparison({ fallbackFont: 'Noto Sans' }), 'before');

    expect(css).toContain('font: 400 20px rubik, "Noto Sans"; color:');
    expect(css).toContain('.ch { font: 400 20px rubik, "Noto Sans"');
  });

  it('drops the layer of a pane with neither a badge nor a chip', () => {
    expect(names(comparison({ badges: false, chips: false }))).not.toContain('before_pill');
    expect(names(comparison({ beforeBadge: null, beforeChip: null }))).not.toContain('before_pill');
  });

  it.each([
    ['row', { labelPosition: 'row' }, undefined],
    ['caption', { labelPosition: 'caption' }, undefined],
    ['column', { labelPosition: 'column' }, 'portraitCaptures'],
  ])('draws no pane pill where the %s labels draw', (_, variables, variant) => {
    expect(names(comparison(variables, variant))).not.toContain('before_pill');
    expect(names(comparison(variables, variant))).not.toContain('after_pill');
  });

  // labelRenderer drawtext keeps the layout's own label and chip, as before the pill became html.
  it.each(VIEWS)('%s: labelRenderer html is the default', (_, variant) => {
    expect(view({ labelRenderer: 'html' }, variant)).toEqual(view({}, variant));
  });

  it.each(VIEWS)('%s: labelRenderer drawtext hands the label and chip to the panes, no pill layer', (_, variant) => {
    const section = view({ labelRenderer: 'drawtext' }, variant);

    expect(section.layout.panes.map((pane: Bag) => [pane.label, pane.chip])).toEqual([
      ['BEFORE', 'Merge base'],
      ['AFTER', 'This branch'],
    ]);
    expect(names(section)).not.toContain('before_pill');
    expect(names(section)).not.toContain('after_pill');
  });

  it('labelRenderer drawtext keeps the old conditions of the label and the chip', () => {
    const panes = (variables: Bag) =>
      comparison({ labelRenderer: 'drawtext', ...variables }).layout.panes.map((pane: Bag) => [pane.label, pane.chip]);

    expect(panes({ chips: false })).toEqual([
      ['BEFORE', undefined],
      ['AFTER', undefined],
    ]);
    expect(panes({ badges: false, afterChip: null })).toEqual([
      [undefined, 'Merge base'],
      [undefined, undefined],
    ]);
    expect(panes({ labelPosition: 'row' })).toEqual([
      [undefined, undefined],
      [undefined, undefined],
    ]);
    expect(names(comparison({ labelRenderer: 'drawtext', labelPosition: 'row' }))).toContain('before_row');
  });

  it('mirrors the pill of the side a wipe enters from to the right edge of the one pane', () => {
    const right = comparison({ reveal: 'wipe' });
    const left = comparison({ reveal: 'wipe', wipeFrom: 'left' });

    expect(pill(right, 'before').css).not.toContain('row-reverse');
    expect(pill(right, 'after').css).toContain('.pl { flex-direction: row-reverse }');
    expect(pill(left, 'before').css).toContain('.pl { flex-direction: row-reverse }');
    expect(pill(left, 'after').css).not.toContain('row-reverse');
    expect([pill(right, 'before'), pill(right, 'after')].map((found) => found.options.position)).toEqual([
      '32:100',
      '32:100',
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { expandSectionsSafe } from 'ffmpeg-video-composer';
import { APP_PARTIALS } from '../src/partials';

// The overrides of the BEFORE / AFTER pill (labels.badgeFill, badgeBorder, badgeBorderOpacity, badgeDot, badgeText,
// badgePadding, badgeCase, badgeTracking): each one changes a single value of the chosen style (solid or tint), on
// the row, column and pane badges of the comparison and on the legend of the intro card. The html renderer draws a
// colour with an @alpha as black, so the fill and the hairline stay full accent layers whose opacity changes.

type Bag = Record<string, any>;

function expanded(ref: string, variables: Bag, orientation: 'landscape' | 'portrait', variant?: string): Bag[] {
  const result = expandSectionsSafe({
    partials: APP_PARTIALS,
    global: { orientation, musicEnabled: false, fps: 30 },
    sections: [{ type: 'partial', ref, prefix: 'e_', ...(variant && { variant }), variables }],
  });

  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return (result.data as Bag).sections;
}

const SHOWN: Bag = {
  beforeRect: [40, 40, 320, 160],
  afterRect: [40, 40, 320, 160],
  beforeCalloutText: 'Look here',
  afterCalloutText: 'Look here',
};

// The html layer that draws the BEFORE badge, in each place of the comparison.
const PLACES: Array<[string, Bag, 'landscape' | 'portrait', string | undefined]> = [
  ['pane', {}, 'landscape', undefined],
  ['row', { labelPosition: 'row' }, 'landscape', undefined],
  ['column', { labelPosition: 'column' }, 'portrait', 'portraitCaptures'],
];

function badge(variables: Bag, place: string): Bag {
  const [, vars, orientation, variant] = PLACES.find(([name]) => name === place) as (typeof PLACES)[number];
  const [section] = expanded('evidence-comparison', { ...SHOWN, ...vars, ...variables }, orientation, variant);

  return (section.inputs as Bag[]).find(
    (input) =>
      input.type === 'html' && String(input.name).startsWith('before_') && String(input.html).includes('BEFORE')
  ) as Bag;
}

const NAMES = PLACES.map(([name]) => name);

describe('evidence comparison: the badge overrides', () => {
  it.each(NAMES)('%s: no override leaves both styles as they were', (place) => {
    for (const badgeStyle of ['solid', 'tint']) {
      const { css } = badge({ badgeStyle }, place);

      expect(css, badgeStyle).not.toContain('display: none');
      expect(css, badgeStyle).not.toContain('overflow: hidden');
      expect(css, badgeStyle).not.toContain('padding-left');
    }
  });

  it.each(NAMES)('%s: each override reaches the tint css', (place) => {
    const css = (variables: Bag) => badge({ badgeStyle: 'tint', ...variables }, place).css as string;

    expect(css({ badgeFill: 0.16 })).toContain(' .bf { opacity: 0.16 }');
    expect(css({ badgeFill: 0 })).toContain(' .bf { opacity: 0 }');
    expect(css({ badgeBorder: 2 })).toContain(' .bo { border-width: 2px }');
    expect(css({ badgeBorder: 0 })).toContain(' .bo { border-width: 0px }');
    expect(css({ badgeBorderOpacity: 0.5 })).toContain(' .bo { opacity: 0.5 }');
    expect(css({ badgeDot: false })).toContain(' .dot { display: none }');
    expect(css({ badgeDot: true })).not.toContain('display: none');
    expect(css({ badgeText: '#123456' })).toContain(' .before.b { color: #123456 } .after.b { color: #123456 }');
    expect(css({ badgePadding: 20 })).toContain(' .b { padding-left: 20px; padding-right: 20px }');
    expect(css({ badgeCase: 'none' })).toContain(' .b { text-transform: none }');
    expect(css({ badgeCase: 'upper' })).toContain(' .b { text-transform: uppercase }');
    expect(css({ badgeTracking: 0.2 })).toContain(' .b { letter-spacing: 0.2em }');
    expect(css({ badgeFill: 0.16 })).not.toContain('@');
  });

  it.each(NAMES)('%s: a text override on solid changes its css and not its markup', (place) => {
    const plain = badge({ badgeStyle: 'solid' }, place);
    const tuned = badge({ badgeStyle: 'solid', badgeText: '$color.fg', badgeCase: 'none', badgeTracking: 0.1 }, place);

    expect(tuned.html).toBe(plain.html);
    expect(tuned.css).toContain(' .before.b { color: $color.fg }');
    expect(tuned.css).toContain(' .b { letter-spacing: 0.1em }');
  });

  it.each(NAMES)('%s: a fill, a hairline or a dot on solid draws the layers of the pill', (place) => {
    const plain = badge({ badgeStyle: 'solid' }, place);
    const filled = badge({ badgeStyle: 'solid', badgeFill: 0.5 }, place);
    const dotted = badge({ badgeStyle: 'solid', badgeDot: true }, place);

    expect(plain.html).not.toContain('class="bf');
    expect(filled.html).toContain('<i class="bf db"></i><i class="bo db"></i><i class="dot db"></i><span class="bt">');
    // The solid block becomes a full accent layer: its own background goes, the layer carries the fill.
    expect(filled.css).toContain('.before.b { background-color: transparent }');
    expect(filled.css).toContain('overflow: hidden');
    expect(filled.css).toContain(' .bf { opacity: 0.5 }');
    // Solid has no dot unless asked for, and no hairline unless given a width.
    expect(filled.css).toContain('.dot { width: 7px; height: 7px; border-radius: 999px; display: none }');
    expect(filled.css).toContain('border-width: 0px');
    expect(dotted.css).toContain(' .dot { display: flex }');
    expect(badge({ badgeStyle: 'solid', badgeDot: false }, place).html).toBe(plain.html);
  });
});

// The legend of the intro card: the same overrides, on the `.badge` of each card style that draws one.
describe('evidence cards: the legend badge overrides', () => {
  const STYLES = ['card', 'kinetic', 'flat', 'document'];
  const legend = (variables: Bag): Bag => {
    const layers = expanded('evidence-cards', { outro: false, ...variables }, 'landscape')
      .flatMap((section) => section.inputs as Bag[])
      .filter((input) => input.type === 'html' && String(input.html).includes('badge'));

    return { html: layers.map((found) => found.html).join(''), css: layers.map((found) => found.css).join('') };
  };

  it.each(STYLES)('%s: each override reaches the tint css', (cardStyle) => {
    const css = (variables: Bag) => legend({ cardStyle, badgeStyle: 'tint', ...variables }).css as string;

    expect(css({ badgeFill: 0.16 })).toContain(' .bf { opacity: 0.16 }');
    expect(css({ badgeBorder: 2 })).toContain(' .bo { border-width: 2px }');
    expect(css({ badgeBorderOpacity: 0.5 })).toContain(' .bo { opacity: 0.5 }');
    expect(css({ badgeDot: false })).toContain(' .dot { display: none }');
    expect(css({ badgeText: '#123456' })).toContain(
      ' .badge.before { color: #123456 } .badge.after { color: #123456 }'
    );
    expect(css({ badgePadding: 20 })).toContain(' .badge { padding-left: 20px; padding-right: 20px }');
    expect(css({ badgeCase: 'none' })).toContain(' .badge { text-transform: none }');
    expect(css({ badgeTracking: 0.2 })).toContain(' .badge { letter-spacing: 0.2em }');
  });

  it.each(STYLES)('%s: no override leaves the solid and tint legends as they were', (cardStyle) => {
    for (const badgeStyle of ['solid', 'tint']) {
      const { css } = legend({ cardStyle, badgeStyle });

      expect(css, badgeStyle).not.toContain('display: none');
      expect(css, badgeStyle).not.toContain('padding-left');
    }
  });

  it.each(STYLES)('%s: a fill on solid draws the layers of the pill', (cardStyle) => {
    const plain = legend({ cardStyle, badgeStyle: 'solid' });
    const filled = legend({ cardStyle, badgeStyle: 'solid', badgeFill: 0.5 });

    expect(plain.html).not.toContain('class="bf');
    expect(filled.html).toContain('<i class="bf db"></i><i class="bo db"></i><i class="dot db"></i><span class="bt">');
    expect(filled.css).toContain('.badge.before { background-color: transparent }');
    expect(filled.css).toContain(' .bf { opacity: 0.5 }');
  });
});

// The synthesis card fades into the outro card: the two share one frame (left edge and width), and neither moves
// its camera, so the fade between them never reads as a zoom.
describe('evidence synthesis and outro: one card frame', () => {
  const card = (sections: Bag[], name: string): Bag => {
    const section = sections.find((entry) => String(entry.name).endsWith(name)) as Bag;

    return (section.inputs as Bag[]).find((input) => input.name === 'card') as Bag;
  };
  const left = (input: Bag): number => Number(String(input.options.position).split(':')[0]);

  it.each([
    ['landscape', undefined, [160, 960]],
    ['portrait', 'portrait', [40, 640]],
  ] as const)(
    '%s: the synthesis card has the left edge and the width of the outro card',
    (orientation, variant, at) => {
      const synthesis = card(expanded('evidence-synthesis', {}, orientation, variant), 'evidence_synthesis');

      expect([left(synthesis), synthesis.width]).toEqual(at);
      for (const cardStyle of ['card', 'kinetic']) {
        const outro = card(
          expanded('evidence-cards', { cardStyle, intro: false }, orientation, variant),
          'evidence_outro'
        );

        expect([left(outro), outro.width], cardStyle).toEqual(at);
      }
    }
  );

  it('takes the shared frame from cardLeft and cardWidth in both partials', () => {
    const frame = { cardLeft: 120, cardWidth: 1040 };
    const synthesis = card(expanded('evidence-synthesis', frame, 'landscape'), 'evidence_synthesis');
    const outro = card(expanded('evidence-cards', { ...frame, intro: false }, 'landscape'), 'evidence_outro');

    expect([left(synthesis), synthesis.width]).toEqual([120, 1040]);
    expect([left(outro), outro.width]).toEqual([120, 1040]);
  });

  it('leaves the synthesis card still, as the outro card is', () => {
    const [synthesis] = expanded('evidence-synthesis', {}, 'landscape');

    expect(synthesis).not.toHaveProperty('camera');
  });
});

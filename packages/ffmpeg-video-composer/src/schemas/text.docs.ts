// The prose of the caption, title card, counter and lower third (text.schemas.ts). Attached by describeSchemaDocs()
// (schema-docs.ts), keyed by schema then path.

export const TEXT_DOCS: Record<string, Record<string, string>> = {
  CaptionSchema: {
    '': 'A styled lower-third / overlay caption rendered as a drawtext filter.',
    text: 'Localised caption text; the active locale is resolved downstream.',
    style: 'Visual preset for the caption (default "bar").',
    position: 'Vertical placement of the caption (default "lower-third").',
    align: 'Horizontal alignment of the caption (default "center").',
    font:
      'Font id (bundled registry), a raw .ttf filename, or { family, weight, style } to resolve any ' +
      'Google Fonts family; overrides the preset font.',
    fontsize: 'Font size in px; overrides the preset size.',
    color: 'Text colour as a CSS hex string; overrides the preset colour.',
    box: 'When true, draws a background box behind the text (preset default otherwise).',
    boxColor: 'Box colour as a CSS hex string when the box is on.',
    boxOpacity: 'Box opacity 0..1 when the box is on.',
    reveal: 'Animated entrance for the caption (fade/rise/slide); default none.',
    effect: 'Drop shadow / outline for legibility over busy footage.',
    wrap:
      'Wrap the caption to the frame (bundled fonts only), one drawtext per line. greedy fills each ' +
      'line; balanced keeps the line count but evens line widths and avoids ending a line on an article ' +
      'or preposition. Default: no wrapping (a single line).',
    fit: 'Shrink the font until the wrapped caption fits maxLines lines (implies wrap, greedy by default).',
    'fit.minSize': 'Smallest font size to shrink to (default 75% of the size).',
    'fit.maxLines': 'Most lines the caption may take (default 2).',
  },
  CounterSchema: {
    '':
      'counter preset: the rolling number (the block text is ignored unless `to` is omitted). It rolls ' +
      'over the block `delay` + `duration` on the block `ease` (a token such as "$expo", a cubic-bezier ' +
      'or a spring), lands exactly on `to` and holds. Without a block duration, the roll lasts 0.6–1.6 ' +
      's, longer for bigger ranges.',
    from: 'Start value (non-negative; use prefix "-" for negatives).',
    to:
      'End value (non-negative). Shown exactly once the roll ends, and held. Omit it to roll up to the ' +
      'first number in the block `text` once form fields resolve ("{{ form_price }}" → "EUR 24", "24,90 ' +
      '€"): the text around it becomes the prefix/suffix, its separators set decimals, grouping and ' +
      'locale; text without a number fades in as is.',
    decimals: 'Digits after the decimal mark (default 0).',
    prefix: 'Text before the number, e.g. "$" or "EUR ".',
    suffix: 'Text after the number, e.g. "%" or " K".',
    locale:
      'Number formatting: the grouping separator and decimal mark (en 1,234.5; fr 1 234,5; de 1.234,5; ' +
      'de-CH 1’234.5). Default: the template’s active locale.',
    grouping:
      'Group thousands with the locale separator. Default: on when the largest value has 5+ integer ' +
      'digits (12,500), off below it so years and short figures (2024, 1500) stay plain.',
    tabular:
      'Tabular digits (default true): every digit sits in a fixed-width slot, so the number does not ' +
      'jitter sideways while it rolls; it only widens when it gains a digit. false draws proportional ' +
      'figures (tighter, but the width breathes every frame).',
    overshoot:
      'Run past the final value by this share of the travelled range, then settle back onto it inside ' +
      'the block duration (0..0.1, default 0). Keep it at 0.02–0.04 for a physical settle; visible only ' +
      'when the share is worth at least one shown unit.',
  },
  LowerThirdSchema: {
    '': 'A title/subtitle lower-third band composited over a clip.',
    title: 'Main line of the lower third.',
    subtitle: 'Supporting line below the title.',
    accent: 'Accent colour: draws an accent bar and the badge background.',
    bandColor: 'Legibility band colour as a CSS hex string (default near-black #0a0f14).',
    boxOpacity: 'Legibility band opacity 0..1 (default 0.6; 0 = no band).',
    position: 'Vertical anchor of the band (default bottom).',
    style:
      'Layout and animation (default: the full-width band). clean-bar: tight boxes behind each line ' +
      'under an accent rule that draws itself. side-rule: no band, a vertical accent rule grows beside ' +
      'the lines. kicker: the subtitle becomes an accent label above the title, underlined by a drawn ' +
      'rule. stack-bars: an accent box for the title and a band box for the subtitle, sliding in one ' +
      'after the other. pill: a rounded pill grows from a dot and the lines fade in inside it. Each ' +
      'style has its own default reveal.',
    badge: 'Optional right-aligned pill (price, step number, badge).',
    reveal: 'Entrance for the lines, staggered (default "rise").',
    effect: 'Drop shadow / outline applied to the title + subtitle for legibility.',
  },
  TitleCardLineStyleSchema: {
    '': 'Per-line font / size / colour override for a title card line.',
    font:
      'Font id (bundled registry), a raw .ttf filename, or { family, weight, style } to resolve any ' +
      'Google Fonts family; overrides the preset font.',
    fontsize: 'Font size in px; overrides the scale-derived size.',
    color: 'Text colour as a CSS hex string; overrides the preset colour.',
  },
  TitleCardSchema: {
    '': 'A kicker / headline / subtitle title card rendered onto a color_background section.',
    kicker: 'Small eyebrow label above the headline.',
    headline: 'Main headline, rendered large.',
    subtitle: 'Supporting line below the headline.',
    kickerStyle: 'Font / size / colour override for the kicker.',
    headlineStyle: 'Font / size / colour override for the headline.',
    subtitleStyle: 'Font / size / colour override for the subtitle.',
    accent: 'Accent colour: draws an underline bar and tints the kicker.',
    align: 'Horizontal alignment of the card (default left).',
    background: 'Fade colour; defaults to the section background colour.',
    reveal: 'Entrance for the lines, staggered top-to-bottom (default "rise").',
    stagger:
      'Seconds between non-empty line entrances, 0..1 (default 0.15). Zero reveals all lines together; ' +
      'the accent follows its line.',
    effect: 'Drop shadow / outline applied to every line for legibility.',
    fade: 'Auto fade-in / fade-out behaviour for the card.',
    'fade.in': 'Auto fade-in over the card (default true).',
    'fade.out': 'Auto fade-out over the card (default true).',
  },
};

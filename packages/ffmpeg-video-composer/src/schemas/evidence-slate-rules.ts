import type { ScopeRuleFinding } from '../core/scopes';

// The cross-key rules of the `evidence` block for lineage C (slate cards, title slates, a zoom and marks per pane).
// Part of evidenceScopeRule (schemas/evidence-rules.ts), Node only.

const SUBTITLE_LENGTH = 90;
const SLATE_KEYS = ['cards.slates', 'cards.marker', 'cards.footer', 'cards.tag', 'cards.wordmarkAccent'];

function at(holder: unknown, dotted: string): unknown {
  return dotted
    .split('.')
    .reduce<unknown>(
      (current, key) =>
        typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[key] : undefined,
      holder
    );
}

function viewportsOf(values: unknown): unknown[] {
  const viewports = at(values, 'viewports');

  return Array.isArray(viewports) ? viewports : [];
}

// The outro subtitle may be longer than one line (a checks card), up to the length the project allows.
function subtitleFindings(merged: unknown): ScopeRuleFinding[] {
  const subtitle = at(merged, 'outro.subtitle');
  const allowed = at(merged, 'outro.subtitleLength');
  const most = typeof allowed === 'number' ? allowed : SUBTITLE_LENGTH;

  const oneLine =
    most > SUBTITLE_LENGTH && at(merged, 'cards.style') !== 'slate'
      ? [
          {
            path: 'outro.subtitleLength',
            code: 'evidence_subtitle_one_line',
            message: `outro.subtitleLength ${most}: only slate cards wrap the outro subtitle freely; ${JSON.stringify(at(merged, 'cards.style') ?? 'card')} cards give it a box of one or two lines and refuse copy past it (html_text_overflow)`,
            hint: 'Keep the subtitle to what its box holds (90 characters), or use cards.style "slate".',
            severity: 'warn' as const,
          },
        ]
      : [];

  if (typeof subtitle !== 'string' || subtitle.length <= most) return oneLine;

  return [
    {
      path: 'outro.subtitle',
      code: 'evidence_copy_too_long',
      message: `outro.subtitle has ${subtitle.length} characters, more than outro.subtitleLength (${most})`,
      hint: 'Shorten it, or raise outro.subtitleLength in leclap.config.json (240 at most).',
      severity: 'error',
    },
    ...oneLine,
  ];
}

function slateKeyFindings(merged: unknown, given: unknown): ScopeRuleFinding[] {
  if (at(merged, 'cards.style') === 'slate') return [];

  return SLATE_KEYS.filter((key) => at(given, key) !== undefined).map((key) => ({
    path: key,
    code: 'scope_ignored_key',
    message: `${key} is read by cards.style "slate" only, and these cards are ${JSON.stringify(at(merged, 'cards.style') ?? 'card')}`,
    hint: 'Set cards.style to "slate", or remove the key.',
    severity: 'warn' as const,
  }));
}

// A title slate shows its viewport's title: a viewport without one gets no slate.
function untitledFindings(merged: unknown, values: unknown): ScopeRuleFinding[] {
  if (at(merged, 'cards.style') !== 'slate' || at(merged, 'cards.slates') !== true) return [];

  return viewportsOf(values).flatMap((viewport, index) =>
    typeof at(viewport, 'title') === 'string'
      ? []
      : [
          {
            path: `viewports[${index}].title`,
            code: 'evidence_slate_untitled',
            message: `viewport ${index} has no title, so no title slate opens its comparison`,
            hint: 'Give the viewport a title (the headline of its slate).',
            severity: 'warn' as const,
          },
        ]
  );
}

// A zoom or a spotlight on the highlights needs one on each side; without it the viewport keeps its own region.
function highlightFindings(merged: unknown, values: unknown): ScopeRuleFinding[] {
  const wanted =
    at(merged, 'motion.zoom.target') === 'highlight' || at(merged, 'motion.spotlight.target') === 'highlight';

  if (!wanted) return [];

  return viewportsOf(values).flatMap((viewport, index) => {
    const sides = at(viewport, 'sides');
    const lit =
      Array.isArray(sides) && sides.length === 2 && sides.every((side) => at(side, 'highlight') !== undefined);

    return lit
      ? []
      : [
          {
            path: `viewports[${index}].sides`,
            code: 'evidence_highlight_missing',
            message: `motion.zoom or motion.spotlight targets the highlights, and a side of viewport ${index} has none`,
            hint: 'Give both sides a highlight, or target the viewport region; this viewport keeps its own region.',
            severity: 'warn' as const,
          },
        ];
  });
}

/** Lineage C: the outro subtitle length, the slate keys, untitled slates and per-pane targets without highlights. */
export function slateScopeFindings(merged: unknown, given: unknown, values?: unknown): ScopeRuleFinding[] {
  return [
    ...subtitleFindings(merged),
    ...slateKeyFindings(merged, given),
    ...untitledFindings(merged, values),
    ...highlightFindings(merged, values),
  ];
}

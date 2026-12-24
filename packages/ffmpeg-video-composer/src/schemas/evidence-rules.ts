import { backdropFindings } from './evidence-backdrop-rules';
import type { ScopeRuleFinding } from '../core/scopes';
import { columnSideFindings, portraitFitFindings } from './evidence-column-rules';
import { fallbackFontFindings } from './evidence-font-rules';
import { labelRendererFindings } from './evidence-label-rules';
import { slateScopeFindings } from './evidence-slate-rules';
import { modeSideFindings } from './evidence-mode-rules';
import { sectionFindings } from './evidence-section-rules';
import { musicFindings } from './evidence-music-rules';
import { labelPositionFor } from './evidence-slate.schemas';

// The cross-key rules of the `evidence` block (registered by schemas/project-file.schemas.ts, Node only): what a
// key set in one layer means once another layer chose the label row or kinetic cards.

// Keys the label row (`labels.position: row`) has no use for: the row draws the pane title on one line beside the
// badge and the callout as text. The row draws only for a landscape viewport in a landscape layout; anywhere else
// the pane labels, and these keys, apply. A key is refused when no viewport renders in pane mode, advised when the
// viewports are not known (a template validated without its content).
const ROW_UNUSED = ['labels.chipSize', 'text.titleLines', 'text.titleLeading', 'callout.lines', 'callout.radius'];
// Keys only the label row reads (its badge width and weight, the square of its callout): advised on when no
// viewport draws the row.
const ROW_ONLY = [
  'labels.badgeWidth',
  'labels.weight',
  'labels.gap',
  'callout.markSize',
  'callout.markStroke',
  'callout.top',
  'text.descGap',
];
// Keys the copy column (`labels.position: column`) has no use for: the chip stays on the intro card and the callout
// is text with a square, not a pill. The column draws only beside portrait captures in a layout that is not
// landscape; a landscape viewport keeps the pane labels, and these keys apply there.
const COLUMN_UNUSED = ['labels.chipSize', 'callout.lines', 'callout.radius'];
// Keys of ROW_ONLY the copy column reads too: its badge and the square of its callout.
const COLUMN_READS = ['labels.badgeWidth', 'labels.weight', 'callout.markSize', 'callout.markStroke'];
// Keys of ROW_ONLY the caption labels read: the badge weight, its gap above the pane, the text's gap below.
const CAPTION_READS = ['labels.weight', 'labels.gap', 'text.descGap'];
const KINETIC_FACES: Record<string, string> = { displayFont: 'Oswald', monoFont: 'Roboto Mono' };

// The family each role weight is drawn in.
const WEIGHT_ROLES: Record<string, string> = {
  'cards.headlineWeight': 'displayFont',
  'cards.summaryWeight': 'bodyFont',
  'cards.ticketWeight': 'monoFont',
  'cards.badgeWeight': 'displayFont',
  'text.titleWeight': 'displayFont',
  'text.descWeight': 'bodyFont',
  'labels.weight': 'labelFont',
  'callout.weight': 'monoFont',
};

function at(holder: unknown, dotted: string): unknown {
  return dotted
    .split('.')
    .reduce<unknown>(
      (current, key) =>
        typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[key] : undefined,
      holder
    );
}

// The position a viewport of this orientation draws (labels.position, a scalar or one per orientation).
function positionFor(merged: unknown, orientation: 'landscape' | 'portrait'): string {
  // A position switched off (null) draws the pane labels.
  return labelPositionFor(at(merged, 'labels.position') ?? undefined, orientation);
}

function orientationOf(viewport: unknown): 'landscape' | 'portrait' {
  return at(viewport, 'orientation') === 'portrait' ? 'portrait' : 'landscape';
}

// Whether a viewport of the video keeps the pane labels: true, false, or undefined when none is known. A portrait
// viewport keeps them unless the copy column draws beside it.
function paneModeUsed(merged: unknown, values: unknown): boolean | undefined {
  const layout = at(merged, 'layout.orientation');

  if (layout !== undefined && layout !== 'landscape') return true;

  const viewports = at(values, 'viewports');

  if (!Array.isArray(viewports) || viewports.length === 0) return undefined;

  return viewports.some((viewport) => orientationOf(viewport) === 'portrait' && !columnBeside(merged, viewport));
}

// The copy column draws beside this viewport: portrait, its position column, the layout not landscape.
function columnBeside(merged: unknown, viewport: unknown): boolean {
  return (
    orientationOf(viewport) === 'portrait' &&
    positionFor(merged, 'portrait') === 'column' &&
    at(merged, 'layout.orientation') !== 'landscape'
  );
}

function rowFindings(merged: unknown, given: unknown, values: unknown): ScopeRuleFinding[] {
  if (positionFor(merged, 'landscape') !== 'row') return [];

  const paneMode = paneModeUsed(merged, values);

  if (paneMode === true) return [];

  return ROW_UNUSED.filter((key) => at(given, key) !== undefined).map((key) => ({
    path: key,
    code: 'scope_ignored_key',
    message: `${key} has no effect with labels.position "row" on landscape viewports: the row draws the pane title on one line and the callout as text`,
    hint: 'Remove the key, or set labels.position to "pane"; a portrait viewport keeps the pane labels and uses it.',
    severity: paneMode === false ? ('error' as const) : ('warn' as const),
  }));
}

// The row draws where the landscape position is row, the layout landscape and the viewport landscape.
function rowDrawn(merged: unknown, values: unknown): boolean {
  if (positionFor(merged, 'landscape') !== 'row') return false;

  const layout = at(merged, 'layout.orientation');

  if (layout !== undefined && layout !== 'landscape') return false;

  const viewports = at(values, 'viewports');

  return !Array.isArray(viewports) || viewports.some((viewport) => orientationOf(viewport) === 'landscape');
}

// The column draws where the portrait position is column, the layout is not landscape and a viewport is portrait:
// true, false, or undefined when the viewports are not known.
function columnDrawn(merged: unknown, values: unknown): boolean | undefined {
  if (positionFor(merged, 'portrait') !== 'column' || at(merged, 'layout.orientation') === 'landscape') return false;

  const viewports = at(values, 'viewports');

  if (!Array.isArray(viewports) || viewports.length === 0) return undefined;

  return viewports.some((viewport) => orientationOf(viewport) === 'portrait');
}

function columnFindings(merged: unknown, given: unknown, values: unknown): ScopeRuleFinding[] {
  if (positionFor(merged, 'portrait') !== 'column' || at(merged, 'layout.orientation') === 'landscape') return [];

  const viewports = at(values, 'viewports');
  const known = Array.isArray(viewports) && viewports.length > 0;

  if (known && !columnDrawn(merged, values)) {
    return [
      {
        path: 'labels.position',
        code: 'evidence_column_unused',
        message:
          'labels.position "column" draws beside portrait captures only, and no viewport of this video is portrait',
        hint: 'Set labels.position to "pane" or "row" for landscape captures.',
        severity: 'warn' as const,
      },
    ];
  }

  if (known && viewports.some((viewport) => orientationOf(viewport) === 'landscape' && !rowBeside(merged))) return [];

  // The keys the column ignores, the row ignores too: where the row draws, its refusal names them.
  if (rowDrawn(merged, values)) return [];

  return COLUMN_UNUSED.filter((key) => at(given, key) !== undefined).map((key) => ({
    path: key,
    code: 'scope_ignored_key',
    message: `${key} has no effect with labels.position "column" on portrait viewports: the chip stays on the intro card and the callout is text`,
    hint: 'Remove the key, or set labels.position to "pane"; a landscape viewport keeps the pane labels and uses it.',
    severity: known ? ('error' as const) : ('warn' as const),
  }));
}

function sizeOf(viewport: unknown): { w: number; h: number } | undefined {
  const [w, h] = [at(viewport, 'width'), at(viewport, 'height')];

  return typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0 ? { w, h } : undefined;
}

function columnSide(merged: unknown, given: unknown, values: unknown): ScopeRuleFinding[] {
  const viewports = at(values, 'viewports');
  const known = Array.isArray(viewports) && viewports.length > 0;
  const portrait = (known ? viewports : []).filter((viewport: unknown) => orientationOf(viewport) === 'portrait');
  const phones = portrait.map((viewport: unknown) => JSON.stringify(at(viewport, 'name') ?? ''));
  const sizes = portrait.map((viewport: unknown) => sizeOf(viewport));

  return columnSideFindings(merged, given, {
    drawn: columnDrawn(merged, values),
    known,
    landscapeLayout: positionFor(merged, 'portrait') === 'column' && at(merged, 'layout.orientation') === 'landscape',
    phones,
    sizes,
  });
}

// A portrait viewport set to the column in a layout forced landscape: its panes are landscape, no column sits beside
// them and it keeps the pane labels. Advised, naming the viewports, since the partial gate stays as it is.
function columnLayoutFindings(merged: unknown, values: unknown): ScopeRuleFinding[] {
  if (positionFor(merged, 'portrait') !== 'column' || at(merged, 'layout.orientation') !== 'landscape') return [];

  const viewports = at(values, 'viewports');
  const phones = (Array.isArray(viewports) ? viewports : []).filter(
    (viewport) => orientationOf(viewport) === 'portrait'
  );

  if (phones.length === 0) return [];

  const path = at(merged, 'labels.position.portrait') === undefined ? 'labels.position' : 'labels.position.portrait';
  const names = phones.map((viewport) => JSON.stringify(at(viewport, 'name') ?? '')).join(', ');

  return [
    {
      path,
      code: 'evidence_column_layout',
      message: `${path} "column" draws beside portrait panes, and layout.orientation "landscape" lays viewport ${names} out in landscape panes: it keeps the pane labels`,
      hint: 'Remove layout.orientation, or set labels.position for landscape.',
      severity: 'warn' as const,
    },
  ];
}

// A landscape viewport draws the row: its position row and the layout landscape (or not set).
function rowBeside(merged: unknown): boolean {
  const layout = at(merged, 'layout.orientation');

  return positionFor(merged, 'landscape') === 'row' && (layout === undefined || layout === 'landscape');
}

function rowOnlyFindings(merged: unknown, given: unknown, values: unknown): ScopeRuleFinding[] {
  const layout =
    positionFor(merged, 'landscape') === 'row' && at(merged, 'layout.orientation') === 'auto'
      ? [
          {
            path: 'layout.orientation',
            code: 'evidence_row_layout',
            message:
              'labels.position "row" draws only in a landscape layout; layout.orientation "auto" keeps the pane labels',
            hint: 'Set layout.orientation to "landscape" to draw the row, or labels.position to "pane".',
            severity: 'warn' as const,
          },
        ]
      : [];

  if (rowDrawn(merged, values)) return layout;

  const column = columnDrawn(merged, values) !== false;
  const caption = positionFor(merged, 'landscape') === 'caption';
  const read = [...(column ? COLUMN_READS : []), ...(caption ? CAPTION_READS : [])];

  return [
    ...layout,
    ...ROW_ONLY.filter((key) => at(given, key) !== undefined && !read.includes(key)).map((key) => ({
      path: key,
      code: 'scope_ignored_key',
      message: `${key} is read by the label row${COLUMN_READS.includes(key) ? ' or the copy column' : ''} only, and no viewport of this video draws it`,
      hint: 'Remove the key, or set labels.position to "row" with a landscape viewport.',
      severity: 'warn' as const,
    })),
  ];
}

// The face CSS picks for a weight a family lacks: 400 tries 500 first, 500 tries 400 first, then lighter
// weights downwards for below 400 and heavier upwards for above 500, then the other side.
function fallbackWeight(wanted: number, faces: number[]): number {
  const lighter = faces.filter((face) => face < wanted).sort((a, b) => b - a);
  const heavier = faces.filter((face) => face > wanted).sort((a, b) => a - b);

  if (wanted === 400 && faces.includes(500)) return 500;

  if (wanted === 500 && faces.includes(400)) return 400;

  if (wanted <= 500) return lighter[0] ?? heavier[0];

  return heavier[0] ?? lighter[0];
}

function weightFindings(merged: unknown, given: unknown): ScopeRuleFinding[] {
  const fonts = at(merged, 'fonts');

  if (!Array.isArray(fonts)) return [];

  return Object.entries(WEIGHT_ROLES).flatMap(([key, role]) => {
    const wanted = at(given, key);
    const family = at(merged, `theme.${role}`);
    const faces = fonts
      .filter((face) => at(face, 'family') === family)
      .map((face) => (typeof at(face, 'weight') === 'number' ? (at(face, 'weight') as number) : 400));

    if (typeof wanted !== 'number' || faces.length === 0 || faces.includes(wanted)) return [];

    return [
      {
        path: key,
        code: 'evidence_font_weight',
        message: `${key} ${wanted}: ${String(family)} has no ${wanted} face; its ${fallbackWeight(wanted, faces)} face draws it`,
        hint: 'Declare that face in fonts, or pick a weight the family has.',
        severity: 'warn' as const,
      },
    ];
  });
}

// The logo beat opens the intro ref: with no intro card there is no beat, and its sound would leave the music on,
// silent, for the whole video.
function logoBeatFindings(merged: unknown): ScopeRuleFinding[] {
  if (at(merged, 'cards.intro') !== false || typeof at(merged, 'cards.logoBeat.media') !== 'string') return [];

  return [
    {
      path: 'cards.logoBeat',
      code: 'evidence_logo_beat_unused',
      message: 'cards.logoBeat plays before the intro card, and cards.intro is false: the video has no logo beat',
      hint: 'Set cards.intro to true, or remove cards.logoBeat.',
      severity: 'warn' as const,
    },
  ];
}

// The player look is read by poster.style player only.
function posterFindings(merged: unknown, given: unknown): ScopeRuleFinding[] {
  if (at(given, 'poster.player') === undefined || at(merged, 'poster.style') === 'player') return [];

  return [
    {
      path: 'poster.player',
      code: 'scope_ignored_key',
      message: 'poster.player is read by poster.style "player" only, and this poster draws the plain bar',
      hint: 'Set poster.style to "player", or remove poster.player.',
      severity: 'warn' as const,
    },
  ];
}

function kineticFindings(merged: unknown, given: unknown, template: unknown): ScopeRuleFinding[] {
  if (at(merged, 'cards.style') !== 'kinetic') return [];

  const faces = Object.entries(KINETIC_FACES).flatMap(([key, face]) => {
    const chosen = at(given, `theme.${key}`);

    return chosen === undefined || chosen === face ? [] : [{ key, face, chosen }];
  });
  const orientation = at(template, 'global.orientation');
  const frame =
    orientation === undefined || orientation === 'landscape'
      ? []
      : [
          {
            path: 'cards.style',
            code: 'evidence_kinetic_frame',
            message: `kinetic cards are laid out for a 1280x720 frame; this video is ${JSON.stringify(orientation)}`,
            hint: 'Use cards.style "card" for this frame.',
            severity: 'warn' as const,
          },
        ];

  return [
    ...faces.map(({ key, face, chosen }) => ({
      path: `theme.${key}`,
      code: 'evidence_kinetic_font',
      message: `kinetic cards draw their ${key === 'displayFont' ? 'headline' : 'ticket and signature'} in ${face}, not ${JSON.stringify(chosen)}`,
      hint: 'Use cards.style "card" to keep one face, or accept the bundled one on the cards.',
      severity: 'warn' as const,
    })),
    ...frame,
  ];
}

/** The cross-key rules of the `evidence` block: what the label row or the copy column ignores or alone reads, and the faces kinetic cards draw. */
export function evidenceScopeRule(
  merged: unknown,
  given: unknown,
  template: unknown,
  values?: unknown
): ScopeRuleFinding[] {
  const findings = [
    ...backdropFindings(merged),
    ...rowFindings(merged, given, values),
    ...columnFindings(merged, given, values),
    ...columnLayoutFindings(merged, values),
    ...columnSide(merged, given, values),
    ...portraitFitFindings(merged),
    ...rowOnlyFindings(merged, given, values),
    ...weightFindings(merged, given),
    ...logoBeatFindings(merged),
    ...musicFindings(merged, given),
    ...posterFindings(merged, given),
    ...kineticFindings(merged, given, template),
    ...slateScopeFindings(merged, given, values),
    ...fallbackFontFindings(merged),
    ...labelRendererFindings(merged, given, values),
    ...modeSideFindings(values, merged),
    ...sectionFindings(values),
  ];

  // A path into the viewports or the sections is the content's (`viewports[0].sides`, `sections[1].at`);
  // `evidence.viewports` is a config key.
  return findings.map((found) =>
    ['viewports[', 'sections['].some((head) => found.path.startsWith(head))
      ? { ...found, root: 'content' as const }
      : found
  );
}

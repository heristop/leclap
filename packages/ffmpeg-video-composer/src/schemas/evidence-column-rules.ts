import type { ScopeRuleFinding } from '../core/scopes';
import { COLUMN_MIN_WIDTH, comparisonColumns } from '../core/layout/comparison-geometry';
import type { ComparisonLayout } from './layout.schemas';

// The cross-key rules of `labels.columnSide` (the copy column at the right of each phone). Part of
// evidenceScopeRule (schemas/evidence-rules.ts), Node only.

const FRAME = { w: 1280, h: 720 };

type Size = { w: number; h: number };

function at(holder: unknown, dotted: string): unknown {
  return dotted
    .split('.')
    .reduce<unknown>(
      (current, key) =>
        typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[key] : undefined,
      holder
    );
}

function numberAt(holder: unknown, dotted: string, fallback: number): number {
  const value = at(holder, dotted);

  return typeof value === 'number' ? value : fallback;
}

/**
 * Whether the phone panes are sized to the room a portrait top or bottom leaves (the engine's `pane: "fit"`): the one
 * condition the template's `paneFit` follows and the column width is measured with.
 */
export function phoneFits(merged: unknown): boolean {
  return at(merged, 'layout.portrait.top') !== undefined || at(merged, 'layout.portrait.bottom') !== undefined;
}

/** A portrait top or bottom resizes the phone, which only the right-hand column follows (the outer one is placed by the template). */
export function portraitFitFindings(merged: unknown): ScopeRuleFinding[] {
  if (!phoneFits(merged) || at(merged, 'labels.columnSide') === 'right') return [];

  return [
    {
      path: 'layout.portrait',
      code: 'evidence_portrait_needs_right_column',
      message: 'layout.portrait.top and bottom resize the phone panes, and the outer copy columns do not follow them',
      hint: 'Use labels.columnSide: right with layout.portrait.top/bottom.',
      severity: 'error' as const,
    },
  ];
}

/** A layout key as a portrait viewport reads it: layout.portrait first, then the top-level key, then the default. */
function portraitKey(merged: unknown, key: string, fallback: number): number {
  return numberAt(merged, `layout.portrait.${key}`, numberAt(merged, `layout.${key}`, fallback));
}

/**
 * What the engine leaves of the phone's half for the column: its narrowest width, in px at 1280 wide, for the phones
 * of the video (a phone viewport of unknown size has the default pane). A portrait top or bottom sizes the pane to
 * the room they leave, at the aspect of the viewport, as the template asks the engine ("fit").
 */
function narrowestColumn(merged: unknown, sizes: Array<Size | undefined>): number {
  const fit = phoneFits(merged);
  const geometry = {
    padding: portraitKey(merged, 'padding', 32),
    gap: portraitKey(merged, 'gap', 32),
    top: portraitKey(merged, 'top', 76),
    bottom: portraitKey(merged, 'bottom', 20),
    columns: 'right',
    ...(fit && { pane: 'fit' }),
  };
  const widths = (sizes.length > 0 ? sizes : [undefined]).flatMap((size) => {
    const panes = [{ source: 'x', ...(size && { size: [size.w, size.h] }) }, { source: 'x' }];
    const layout = { panes, geometry } as unknown as ComparisonLayout;

    return (comparisonColumns(layout, FRAME, 'portrait') ?? []).map((column) => column.w);
  });

  return Math.min(...widths);
}

/**
 * labels.columnSide: refused where no viewport draws the column (advised while the viewports are not known; a layout
 * forced landscape is advised once, by evidence_column_layout), and refused where the padding and the gap leave the
 * column too narrow to read.
 */
export function columnSideFindings(
  merged: unknown,
  given: unknown,
  values: {
    drawn: boolean | undefined;
    known: boolean;
    landscapeLayout: boolean;
    phones: string[];
    sizes: Array<Size | undefined>;
  }
): ScopeRuleFinding[] {
  if (at(given, 'labels.columnSide') === undefined) return [];

  if (values.drawn === true) return tooNarrow(merged, values);

  if (values.landscapeLayout) return [];

  return [
    {
      path: 'labels.columnSide',
      code: 'scope_ignored_key',
      message: 'labels.columnSide has no effect: no portrait viewport of this video draws the copy column',
      hint: 'Remove the key, or set labels.position (portrait) to "column" with a portrait viewport.',
      severity: values.known ? ('error' as const) : ('warn' as const),
    },
  ];
}

function tooNarrow(merged: unknown, values: { phones: string[]; sizes: Array<Size | undefined> }): ScopeRuleFinding[] {
  if (at(merged, 'labels.columnSide') !== 'right') return [];

  const width = narrowestColumn(merged, values.sizes);

  if (width >= COLUMN_MIN_WIDTH) return [];

  const named = values.phones.length > 0 ? ` beside viewport ${values.phones.join(', ')}` : '';

  return [
    {
      path: 'labels.columnSide',
      code: 'evidence_column_too_small',
      message: `labels.columnSide "right" leaves a ${Math.max(0, width)}px column${named}: under ${COLUMN_MIN_WIDTH}px it cannot hold the copy`,
      hint: 'Lower layout.padding or layout.gap, or set labels.columnSide to "outer".',
      severity: 'error' as const,
    },
  ];
}

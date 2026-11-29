import type { ScopeRuleFinding } from '../core/scopes';
import { COLUMN_MIN_WIDTH, comparisonColumns } from '../core/layout/comparison-geometry';
import type { ComparisonLayout } from './layout.schemas';

// The cross-key rules of `labels.columnSide` (the copy column at the right of each phone). Part of
// evidenceScopeRule (schemas/evidence-rules.ts), Node only.

const FRAME = { w: 1280, h: 720 };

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

/** What the engine leaves of the phone's half for the column: its narrowest width, in px at 1280 wide. */
function narrowestColumn(merged: unknown): number {
  const geometry = { padding: numberAt(merged, 'layout.padding', 32), gap: numberAt(merged, 'layout.gap', 32) };
  const layout = { geometry: { ...geometry, columns: 'right' } } as unknown as ComparisonLayout;
  const columns = comparisonColumns(layout, FRAME, 'portrait') ?? [];

  return Math.min(...columns.map((column) => column.w));
}

/**
 * labels.columnSide: refused where no viewport draws the column (advised while the viewports are not known; a layout
 * forced landscape is advised once, by evidence_column_layout), and refused where the padding and the gap leave the
 * column too narrow to read.
 */
export function columnSideFindings(
  merged: unknown,
  given: unknown,
  values: { drawn: boolean | undefined; known: boolean; landscapeLayout: boolean; phones: string[] }
): ScopeRuleFinding[] {
  if (at(given, 'labels.columnSide') === undefined) return [];

  if (values.drawn === true) return tooNarrow(merged, values.phones);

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

function tooNarrow(merged: unknown, phones: string[]): ScopeRuleFinding[] {
  if (at(merged, 'labels.columnSide') !== 'right') return [];

  const width = narrowestColumn(merged);

  if (width >= COLUMN_MIN_WIDTH) return [];

  const named = phones.length > 0 ? ` beside viewport ${phones.join(', ')}` : '';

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

import type { ScopeRuleFinding } from '../core/scopes';
import { labelPositionFor } from './evidence-slate.schemas';

// Part of evidenceScopeRule (schemas/evidence-rules.ts), Node only: with labels.renderer drawtext the comparison
// layout draws the pane pill and chip itself, a square block in the label font alone, so the looks of the html pill
// do not reach it. They still reach the row, column and caption badges and the intro card legend, so the advisory
// stands only when a viewport draws the pane placement, and only on what the config sets: the tint look the shells
// default to is no choice of the author's.

function at(holder: unknown, dotted: string): unknown {
  return dotted
    .split('.')
    .reduce<unknown>(
      (current, key) =>
        typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[key] : undefined,
      holder
    );
}

function given(value: unknown): boolean {
  return value !== undefined && value !== null;
}

const IGNORED: Array<{ path: string; set: (value: unknown) => boolean; what: string }> = [
  { path: 'labels.badgeStyle', set: (value) => value === 'tint', what: 'the tint style' },
  { path: 'labels.badgeRadius', set: (value) => typeof value === 'number', what: 'a corner radius' },
  { path: 'labels.badgeFill', set: given, what: 'a fill opacity' },
  { path: 'labels.badgeBorder', set: given, what: 'a hairline width' },
  { path: 'labels.badgeBorderOpacity', set: given, what: 'a hairline opacity' },
  { path: 'labels.badgeDot', set: given, what: 'a dot' },
  { path: 'labels.badgeText', set: given, what: 'a label colour' },
  { path: 'labels.badgePadding', set: given, what: 'a padding' },
  { path: 'labels.badgeCase', set: given, what: 'a letter case' },
  { path: 'labels.badgeTracking', set: given, what: 'a letter spacing' },
  { path: 'theme.fallbackFont', set: (value) => typeof value === 'string', what: 'the fallback font' },
];

// Whether this comparison viewport draws the pane pill, as the evidence-comparison partial decides: a wipe always
// does; a landscape viewport unless the row or caption draws (a landscape layout); a portrait one unless the column
// draws (a layout that is not landscape).
function paneDrawn(merged: unknown, viewport: unknown): boolean {
  if (at(viewport, 'reveal') === 'wipe') return true;

  const orientation = at(viewport, 'orientation') === 'portrait' ? 'portrait' : 'landscape';
  const position = labelPositionFor(at(merged, 'labels.position') ?? undefined, orientation);
  const layout = at(merged, 'layout.orientation');

  if (orientation === 'landscape') {
    return !(['row', 'caption'].includes(position) && (layout === undefined || layout === 'landscape'));
  }

  return !(position === 'column' && layout !== 'landscape');
}

// Some viewport of the video draws the pane pill. With no viewport known (a template validated without its
// content), the default one: a landscape comparison.
function paneUsed(merged: unknown, values: unknown): boolean {
  const viewports = at(values, 'viewports');
  const known = Array.isArray(viewports) && viewports.length > 0 ? (viewports as unknown[]) : [{}];

  return known.some((viewport) => at(viewport, 'mode') !== 'walkthrough' && paneDrawn(merged, viewport));
}

/** evidence_label_renderer_ignored for each pill look the config sets that the drawtext pane pill does not take, where it draws. */
export function labelRendererFindings(merged: unknown, config: unknown, values?: unknown): ScopeRuleFinding[] {
  if (at(merged, 'labels.renderer') !== 'drawtext' || !paneUsed(merged, values)) return [];

  return IGNORED.filter(({ path, set }) => set(at(config, path))).map(({ path, what }) => ({
    path,
    code: 'evidence_label_renderer_ignored',
    message: `labels.renderer "drawtext" draws the pane pill and chip without ${what}: ${path} has no effect on them`,
    hint: 'Set labels.renderer to "html" (the default), or remove the key.',
    severity: 'warn' as const,
  }));
}

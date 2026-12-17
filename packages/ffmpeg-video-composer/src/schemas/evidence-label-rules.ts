import type { ScopeRuleFinding } from '../core/scopes';

// Part of evidenceScopeRule (schemas/evidence-rules.ts), Node only: with labels.renderer drawtext the comparison
// layout draws the pane pill and chip itself, a square block in the label font alone, so the looks of the html pill
// do not reach it. They still reach the row, column and caption badges and the intro card legend.

function at(holder: unknown, dotted: string): unknown {
  return dotted
    .split('.')
    .reduce<unknown>(
      (current, key) =>
        typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[key] : undefined,
      holder
    );
}

const IGNORED: Array<{ path: string; set: (value: unknown) => boolean; what: string }> = [
  { path: 'labels.badgeStyle', set: (value) => value === 'tint', what: 'the tint style' },
  { path: 'labels.badgeRadius', set: (value) => typeof value === 'number', what: 'a corner radius' },
  { path: 'theme.fallbackFont', set: (value) => typeof value === 'string', what: 'the fallback font' },
];

/** evidence_label_renderer_ignored for each pill look the drawtext pane pill does not take. */
export function labelRendererFindings(merged: unknown): ScopeRuleFinding[] {
  if (at(merged, 'labels.renderer') !== 'drawtext') return [];

  return IGNORED.filter(({ path, set }) => set(at(merged, path))).map(({ path, what }) => ({
    path,
    code: 'evidence_label_renderer_ignored',
    message: `labels.renderer "drawtext" draws the pane pill and chip without ${what}: ${path} has no effect on them`,
    hint: 'Set labels.renderer to "html" (the default), or remove the key if only the pane labels draw.',
    severity: 'warn' as const,
  }));
}

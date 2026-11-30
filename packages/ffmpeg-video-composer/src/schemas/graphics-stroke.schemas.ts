import { z } from 'zod';
import { FxTargetSchema } from './fx.schemas';

// The prose of these schemas lives in graphics-stroke.docs.ts, attached by describeSchemaDocs() (schema-docs.ts)
// where a JSON schema is built: the browser validates with the schemas alone.

// ── fields of the stroke graphics: frame, corners, underline (editor/presets/stroke-*.ts) ────────────────
//
// Every field here is optional; the defaults are derived from the context: a trace that starts top-left
// with a short head fade, even-pixel strokes, a visible exit before `until` (or the end of the section) and, for frame/corners, contrast-aware colour.

export const STROKE_EXITS = ['none', 'fade', 'retract', 'expand'] as const;
export const FRAME_TRACES = ['sides', 'path', 'split', 'fade'] as const;
export const CORNER_TRACES = ['together', 'clockwise', 'fade'] as const;
export const STROKE_CONTRASTS = ['none', 'auto', 'shadow'] as const;
export const UNDERLINE_CAPS = ['square', 'round'] as const;

const exitFields = {
  exit: z.enum(STROKE_EXITS).optional(),
  exitDuration: z.number().min(0.1).max(1.5).optional(),
};

const outlineFields = {
  ...exitFields,
  target: FxTargetSchema.optional(),
  frame: z.tuple([z.number().min(0), z.number().min(0), z.number().positive(), z.number().positive()]).optional(),
  clearance: z.number().min(-200).max(400).optional(),
  paneInset: z.number().min(-64).max(64).optional(),
  radius: z.number().min(0).max(400).optional(),
  contrast: z.enum(STROKE_CONTRASTS).optional(),
};

/** `paneInset` places a frame against a pane rectangle: it needs `target: { pane, rect }` or "pane:<i>" with `frame`. */
export function paneInsetIssue(g: { paneInset?: number; target?: unknown; frame?: unknown }): string | null {
  if (g.paneInset === undefined) return null;

  const object = typeof g.target === 'object' && g.target !== null && 'pane' in g.target;
  const named = typeof g.target === 'string' && /^pane:\d+$/.test(g.target) && g.frame !== undefined;

  return object || named ? null : 'paneInset needs target {pane, rect}, or "pane:<i>" with a frame rectangle';
}

export const frameStrokeFields = {
  ...outlineFields,
  trace: z.enum(FRAME_TRACES).optional(),
};

export const cornerStrokeFields = {
  ...outlineFields,
  trace: z.enum(CORNER_TRACES).optional(),
  spread: z.number().min(1).max(1.3).optional(),
};

export const underlineStrokeFields = {
  ...exitFields,
  caps: z.enum(UNDERLINE_CAPS).optional(),
  settle: z.number().min(0).max(0.12).optional(),
};

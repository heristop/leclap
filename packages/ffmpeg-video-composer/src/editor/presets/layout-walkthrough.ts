// The `walkthrough` section layout as one sub-graph: one capture, redacted first (before any trim or fit),
// trimmed, brought to the section's frame rate, contain-fitted into its pane with a letterbox and overlaid on the
// section's own frame at the pane origin. It reproduces the walkthrough partial's scale + pad on a section of its
// own, so the per-step focus is drawn on the composed frame (layout-walkthrough-marks.ts).
//
// The capture path never appears in a filter string: it is registered as an extra input (`-i`).

import type { Filter, FilterGraphChain } from '@/core/types';
import type { Fit, Rect } from '@/core/layout/comparison-geometry';
import type { WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import { REDACT_DEFAULT_BLOCK } from '../../schemas/redact.schemas';
import { walkthroughPlace } from '../../core/layout/walkthrough-geometry';
import { classifyLayoutSource } from '../../core/layout/sources';
import { fmt } from '../../core/motion/hermite';
import { RedactError } from './redact-chain';
import { redactedSourceLegs } from './layout-comparison-redact';
import type { LayoutEnv } from './layout-env';
import { highlightMarks, spotlightMarks } from './layout-walkthrough-marks';

const P = 'wlk_';
const LETTERBOX = '#000000';

// The fit: lanczos to the contain size at its offset when the capture size is known, else the decrease scale and
// a centred pad (the partial's own filters).
function fitFilters(rect: Rect, fit: Fit | null, letterbox: string): Filter[] {
  if (!fit) {
    return [
      { type: 'scale', value: `${rect.w}:${rect.h}:force_original_aspect_ratio=decrease:force_divisible_by=2` },
      { type: 'setsar', value: '1' },
      { type: 'pad', value: `${rect.w}:${rect.h}:(ow-iw)/2:(oh-ih)/2:${letterbox}` },
    ];
  }

  return [
    { type: 'scale', value: `${fit.w}:${fit.h}:flags=lanczos` },
    { type: 'setsar', value: '1' },
    { type: 'pad', value: `${rect.w}:${rect.h}:${fit.x}:${fit.y}:${letterbox}` },
  ];
}

function trimFilters(layout: WalkthroughLayout, env: LayoutEnv): Filter[] {
  const duration = env.duration > 0 ? `:duration=${fmt(env.duration)}` : '';

  return [
    { type: 'trim', value: `start=${fmt(layout.trim?.from ?? 0)}${duration}` },
    { type: 'setpts', value: 'PTS-STARTPTS' },
  ];
}

// The capture's input label; a source that is not a media capture stops the render (a redaction says so first).
function captureInput(layout: WalkthroughLayout, env: LayoutEnv): string {
  const source = classifyLayoutSource(layout.source, env.sections, env.self, env.bindings);
  const label = source?.kind === 'media' ? env.input(`${P}0`, { url: source.url, still: source.still }) : null;

  if (label) return label;

  if (layout.redact?.length) {
    throw new RedactError(
      'redact_unavailable',
      'walkthrough pane: only a media capture can be redacted, and its source is not one; the render stops rather ' +
        'than skip a redaction'
    );
  }

  throw new Error(`[walkthrough] "${layout.source}" is not a capture: name a media path or a --video binding`);
}

/** The walkthrough layout as a sub-graph: the section frame in, the frame with the capture in its pane out. */
export function walkthroughGraph(layout: WalkthroughLayout, env: LayoutEnv): FilterGraphChain[] {
  const raw = captureInput(layout, env);
  const place = walkthroughPlace(layout, env);
  const { rect, fit } = place;
  const letterbox = env.color(layout.geometry?.letterbox ?? LETTERBOX);
  const filters = [
    ...trimFilters(layout, env),
    { type: 'fps', value: String(env.fps) },
    ...fitFilters(rect, fit, letterbox),
  ];

  function body(picture: string): FilterGraphChain[] {
    return [{ inputs: [picture], filters, outputs: [`${P}p`] }];
  }

  // A redaction clamps to the probed capture, never to the declared `size`.
  const site = {
    rects: layout.redact ?? [],
    block: layout.redactBlock ?? REDACT_DEFAULT_BLOCK,
    size: env.sizes?.[0] ?? null,
    missing: env.missing,
    prefix: `${P}r_`,
    picture: `${P}r`,
    owner: 'walkthrough pane',
  };

  // Built after the redaction legs: a redaction that cannot be applied stops the render before any focus advisory.
  const legs = redactedSourceLegs(site, raw, body);
  const draw = layout.focus?.style === 'spotlight' ? spotlightMarks : highlightMarks;
  const marks = draw(layout, place, env, (message) => env.warn?.(message));

  return [
    { filters: [{ type: 'null' }], outputs: [`${P}c`] },
    ...legs,
    { inputs: [`${P}c`, `${P}p`], filters: [{ type: 'overlay', value: `${rect.x}:${rect.y}` }, ...marks] },
  ];
}

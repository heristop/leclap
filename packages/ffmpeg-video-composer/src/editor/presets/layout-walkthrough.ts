// The `walkthrough` section layout as one sub-graph: one capture, redacted first (before any trim or fit),
// trimmed, brought to the section's frame rate, contain-fitted into its pane with a letterbox and overlaid on the
// section's own frame at the pane origin. It reproduces the walkthrough partial's scale + pad on a section of its
// own, so the per-step focus is drawn on the composed frame (layout-walkthrough-marks.ts), or, for the zoom style,
// filmed by a camera on the redacted capture before the pad (layout-walkthrough-camera.ts). A cursor is drawn on the
// pane picture before the marks (layout-walkthrough-cursor.ts), so the focus dims it like the rest of the capture.
//
// The capture path never appears in a filter string: it is registered as an extra input (`-i`).

import type { Filter, FilterGraphChain } from '@/core/types';
import type { Fit, Rect } from '@/core/layout/comparison-geometry';
import type { WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import { REDACT_DEFAULT_BLOCK } from '../../schemas/redact.schemas';
import { walkthroughPlace, type WalkthroughPlace } from '../../core/layout/walkthrough-geometry';
import { walkthroughCapture, type LayoutSource } from '../../core/layout/sources';
import { fmt } from '../../core/motion/hermite';
import { RedactError } from './redact-chain';
import { redactedSourceLegs } from './layout-comparison-redact';
import type { LayoutEnv } from './layout-env';
import { highlightMarks, spotlightMarks } from './layout-walkthrough-marks';
import { cameraFilters } from './layout-walkthrough-camera';
import { SUPERSAMPLE } from './layout-comparison-focus';
import { cursorChains } from './layout-walkthrough-cursor';
import { lookChains } from './layout-walkthrough-looks';
import { ignoredByClassic } from '../../schemas/focus-looks';

const P = 'wlk_';
const LETTERBOX = '#000000';

// After the camera's zoompan, already at the fitted size: only the pad into the pane.
function padFilter(rect: Rect, fit: Fit, letterbox: string): Filter {
  return { type: 'pad', value: `${rect.w}:${rect.h}:${fit.x}:${fit.y}:${letterbox}` };
}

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

// A media capture's input, or a project_video section's own recording; null for anything else.
function captureLabel(source: LayoutSource | null, env: LayoutEnv): string | null {
  if (source?.kind === 'media') return env.input(`${P}0`, { url: source.url, still: source.still });

  return source?.kind === 'clip' && source.section === env.self ? env.input(`${P}0`, { clip: source.section }) : null;
}

// The capture's input label; a source that is not a media capture stops the render (a redaction says so first).
function captureInput(layout: WalkthroughLayout, env: LayoutEnv): string {
  const label = captureLabel(walkthroughCapture(layout.source, env.sections, env.self, env.bindings), env);

  if (label) return label;

  if (layout.redact?.length) {
    throw new RedactError(
      'redact_unavailable',
      'walkthrough pane: only a media capture can be redacted, and its source is not one; the render stops rather ' +
        'than skip a redaction'
    );
  }

  throw new Error(
    `[walkthrough] "${layout.source}" is not a capture: name a media path, a --video binding or the project_video section itself`
  );
}

// The pane's picture after the trim and the section rate: the zoom style's camera (supersample + zoompan) then the
// pad, or the plain fit, which is also where a camera that cannot run degrades to. With a cursor under the camera,
// the chain is cut after the supersample: the cursor is drawn on the capture the camera films, so it rides the zoom.
function paneChains(layout: WalkthroughLayout, place: WalkthroughPlace, env: LayoutEnv, picture: string) {
  const { rect, fit } = place;
  const letterbox = env.color(layout.geometry?.letterbox ?? LETTERBOX);
  const camera = layout.focus?.style === 'zoom' ? cameraFilters(layout, place, env, warnOf(env)) : null;
  const head = [...trimFilters(layout, env), { type: 'fps', value: String(env.fps) }];

  if (!camera || !fit) {
    const plain = [...head, ...fitFilters(rect, fit, letterbox)];

    return { chains: [{ inputs: [picture], filters: plain, outputs: [`${P}p`] }], filmed: false };
  }

  const [supersample, ...film] = camera;
  const tail = [...film, padFilter(rect, fit, letterbox)];
  const labels = { picture: `${P}s`, out: `${P}z` };
  const cursor = cursorChains(layout, place, env, labels, SUPERSAMPLE);

  if (!cursor) {
    const whole = [...head, ...camera, padFilter(rect, fit, letterbox)];

    return { chains: [{ inputs: [picture], filters: whole, outputs: [`${P}p`] }], filmed: true };
  }

  return {
    chains: [
      { inputs: [picture], filters: [...head, supersample], outputs: [labels.picture] },
      ...cursor,
      { inputs: [labels.out], filters: tail, outputs: [`${P}p`] },
    ],
    filmed: true,
  };
}

function warnOf(env: LayoutEnv): (message: string) => void {
  return (message) => env.warn?.(message);
}

// The marks drawn on the composed frame: a highlight box or classic spotlight veils; the zoom draws none.
function frameMarks(layout: WalkthroughLayout, place: WalkthroughPlace, env: LayoutEnv): Filter[] {
  const style = layout.focus?.style;

  if (style === 'zoom') return [];

  const draw = style === 'spotlight' ? spotlightMarks : highlightMarks;

  return draw(layout, place, env, warnOf(env));
}

// A spotlight in a look past classic, drawn on the pane picture before it is laid on the frame; null draws classic.
function paneLook(layout: WalkthroughLayout, place: WalkthroughPlace, env: LayoutEnv): FilterGraphChain[] | null {
  const focus = layout.focus;

  if (focus?.style !== 'spotlight') return null;

  const ignored = ignoredByClassic(focus);

  if (ignored.length > 0) {
    env.warn?.(
      `[walkthrough_look_ignored] walkthrough pane: the classic spotlight does not draw ${ignored.join(', ')}; ` +
        'set focus.look to soft, rounded, ring or lift'
    );
  }

  if ((focus.look ?? 'classic') === 'classic') return null;

  return lookChains(layout, place, env, { picture: `${P}p`, out: `${P}f` }, warnOf(env));
}

function paneLabel(label: string): string {
  return label === `${P}p` ? `${P}q` : label;
}

/** The walkthrough layout as a sub-graph: the section frame in, the frame with the capture in its pane out. */
export function walkthroughGraph(layout: WalkthroughLayout, env: LayoutEnv): FilterGraphChain[] {
  const raw = captureInput(layout, env);
  const place = walkthroughPlace(layout, env);
  const { rect } = place;
  // Built inside the redaction's legs: the zoom reads the redacted capture (and the cursor is drawn on it before the
  // camera), and a redaction that cannot be applied stops the render before any focus advisory.
  const camera = { filmed: false };

  function body(picture: string): FilterGraphChain[] {
    const pane = paneChains(layout, place, env, picture);

    camera.filmed = pane.filmed;

    return pane.chains;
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
  // Unless the camera carries it, the cursor reads the fitted pane and hands the frame overlay the same label, so
  // without one nothing changes.
  const cursor = camera.filmed ? null : cursorChains(layout, place, env, { picture: `${P}q`, out: `${P}p` });
  const pane = cursor
    ? [...legs.map((chain) => ({ ...chain, outputs: chain.outputs?.map(paneLabel) })), ...cursor]
    : legs;
  const look = paneLook(layout, place, env);

  if (look) {
    return [
      { filters: [{ type: 'null' }], outputs: [`${P}c`] },
      ...pane,
      ...look,
      { inputs: [`${P}c`, `${P}f`], filters: [{ type: 'overlay', value: `${rect.x}:${rect.y}` }] },
    ];
  }

  const marks = frameMarks(layout, place, env);

  return [
    { filters: [{ type: 'null' }], outputs: [`${P}c`] },
    ...pane,
    { inputs: [`${P}c`, `${P}p`], filters: [{ type: 'overlay', value: `${rect.x}:${rect.y}` }, ...marks] },
  ];
}

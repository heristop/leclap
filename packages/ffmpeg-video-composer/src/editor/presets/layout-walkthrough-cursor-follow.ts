// The page cursor of a walkthrough cursor (`follow: "page"`): the kinds a track recorded (CURSOR_KINDS)
// as the skins the cursor switches through, and the frames each one shows on. layout-walkthrough-cursor.ts draws one
// leg and one overlay per skin, each enabled over its own frames: a cut on the frame of the event, like the page's.

import type { CursorEvent } from '../../core/cursor/cursor-track';
import { fmt } from '../../core/motion/hermite';
import type { CursorKind } from '../../schemas/layout-cursor.schemas';
import type { CursorSkin } from './cursor-sprite';
import type { CursorEnv } from './layout-cursor-env';

/** Page cursor switches drawn per clip at most (each adds a window to an overlay's enable): later ones hold the last. */
const MAX_SWITCHES = 48;

/** What a span draws: a built-in sprite, or the project's own image (`cursor.skin: { image }`). */
export type SpanSkin = CursorSkin | 'image';

/** A skin and the clip times it shows from, each until the next span of another skin (the last to the end). */
export interface SkinSpan {
  skin: SpanSkin;
  from: number;
}

/** The first frame at or after `t`. */
export function frameAt(t: number, fps: number): number {
  return Math.max(0, Math.ceil(t * fps - 1e-6)) / fps;
}

// Half a frame before `t`, so a frame time never lands on a window's edge.
function edge(t: number, fps: number): string {
  return fmt(t - 0.5 / fps);
}

// The skin a page cursor kind draws: the chosen skin for the arrow, the skin of the same name for any other.
function skinOfKind(kind: CursorKind, chosen: SpanSkin): SpanSkin {
  return kind === 'arrow' ? chosen : kind;
}

// The skins the page cursor switches through, from the first frame at or after each event that names another one;
// an event at or after the clip end changes nothing, and at most MAX_SWITCHES switches count (an advisory past them,
// and the last skin held).
export function pageSpans(events: readonly CursorEvent[], chosen: SpanSkin, env: CursorEnv): SkinSpan[] {
  const spans: SkinSpan[] = [{ skin: chosen, from: 0 }];

  for (const event of events) {
    if (event.t >= env.duration) continue;

    const skin = event.kind ? skinOfKind(event.kind, chosen) : (spans.at(-1) as SkinSpan).skin;
    const from = frameAt(Math.max(0, event.t), env.fps);
    const last = spans.at(-1) as SkinSpan;

    if (skin === last.skin) continue;

    if (from <= last.from) {
      last.skin = skin;
      continue;
    }

    spans.push({ skin, from });
  }

  const merged = spans.filter((span, i) => i === 0 || span.skin !== spans[i - 1].skin);

  if (merged.length - 1 <= MAX_SWITCHES) return merged;

  env.warn?.(
    `[cursor_kind_switches_capped] ${env.owner}: the page cursor changes ${merged.length - 1} times in the clip, the first ${MAX_SWITCHES} switch the sprite; it keeps the last one after them`
  );

  return merged.slice(0, MAX_SWITCHES + 1);
}

// The frames a skin shows on, as an enable expression: each of its spans, its edges half a frame before the frame
// the switch lands on, so a frame time never falls on one.
export function enableOf(spans: readonly SkinSpan[], skin: SpanSkin, fps: number): string {
  return spans
    .flatMap((span, i) => {
      if (span.skin !== skin) return [];

      const bounds = [
        ...(span.from > 0 ? [`gte(t,${edge(span.from, fps)})`] : []),
        ...(i + 1 < spans.length ? [`lt(t,${edge(spans[i + 1].from, fps)})`] : []),
      ];

      return [bounds.length > 0 ? bounds.join('*') : '1'];
    })
    .join('+');
}

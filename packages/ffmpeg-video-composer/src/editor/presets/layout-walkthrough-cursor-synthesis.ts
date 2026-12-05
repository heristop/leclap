// A walkthrough's cursor made from its focus steps, for a capture with no pointer track (`cursor.synthesize`): the
// track is made once the capture size is known and goes through the same plan as a recorded one.

import type { Size } from '../../core/layout/comparison-geometry';
import type { WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import type { WalkthroughCursor } from '../../schemas/layout-cursor.schemas';
import { synthesizeCursorTrack } from '../../core/cursor/synthesize-track';
import type { CursorEnv } from './layout-cursor-env';

// Why a cursor cannot be made from the focus steps, or null.
function synthesisBlock(layout: WalkthroughLayout, size: Size | null): string | null {
  if (!layout.focus) return 'the layout has no focus steps to follow';

  return size ? null : 'the capture size is unknown';
}

// The cursor with the track made from the focus steps, when it has none and asks to (`synthesize`): a recorded track
// always wins. The same cursor otherwise; null, with an advisory, when there is nothing to make one from.
function synthesized(layout: WalkthroughLayout, cursor: WalkthroughCursor, size: Size | null, host: CursorEnv) {
  if (cursor.track !== undefined || cursor.synthesize !== true) return cursor;

  const why = synthesisBlock(layout, size);

  if (why || !layout.focus || !size) {
    host.warn?.(`[cursor_unavailable] ${host.owner}: ${why}, so the cursor is not synthesized`);

    return null;
  }

  const track = synthesizeCursorTrack({
    steps: layout.focus.steps,
    size,
    duration: host.duration,
    trimFrom: layout.trim?.from ?? 0,
    hand: cursor.follow === 'page',
  });

  // Made on the clip's own clock, so the recorder's `offset` (a lag between a log and its frame) has nothing to line up.
  return { ...cursor, track, offset: 0 };
}

/**
 * The layout's cursor, with the track made from its focus steps when it names none and asks to (a recorded track
 * always wins); null when there is none or it is hidden (nothing is said: a viewport can switch off a house cursor
 * whatever its track) and, with an advisory, when there is nothing to make one from.
 */
export function withSynthesis(layout: WalkthroughLayout, size: Size | null, host: CursorEnv): WalkthroughCursor | null {
  const cursor = layout.cursor;

  if (!cursor || cursor.visible === false) return null;

  return synthesized(layout, cursor, size, host);
}

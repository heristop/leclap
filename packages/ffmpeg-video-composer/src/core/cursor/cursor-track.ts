// Reads a pointer track (the file recordCursor in services/capture/cursor.ts writes). Pure: the CLI reads the file and
// hands the parsed JSON here, the layout lowering reads an inline track the same way. Beyond its shape, a track must
// run forward in time and pair every press with a release, or the click effects would not know where they end.

import {
  CURSOR_MAX_EVENTS,
  CursorTrackSchema,
  cursorEventsProblem,
  type CursorEvent,
  type CursorTrack,
} from '../../schemas/layout-cursor.schemas';

export { CURSOR_MAX_EVENTS, cursorEventsProblem, type CursorEvent, type CursorTrack };

export type ParsedCursorTrack = { track: CursorTrack } | { problem: string };

function issuePath(path: readonly PropertyKey[]): string {
  return path.reduce<string>(
    (text, key) => (typeof key === 'number' ? `${text}[${key}]` : `${text}.${String(key)}`),
    ''
  );
}

/** The track, or why it is not one (the message names the key, e.g. `events[3]`). */
export function parseCursorTrack(value: unknown): ParsedCursorTrack {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { problem: 'a cursor track is an object { version, size, events }' };
  }

  const parsed = CursorTrackSchema.safeParse(value);

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const at = issuePath(issue.path).replace(/^\./, '') || 'track';

    if (issue.code === 'custom') return { problem: issue.message };

    const tooMany = issue.code === 'too_big' && at === 'events';

    return { problem: tooMany ? `events: more than ${CURSOR_MAX_EVENTS} events` : `${at}: ${issue.message}` };
  }

  return { track: parsed.data };
}

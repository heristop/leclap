// What `leclap capture` does to the content file once a side is recorded, as one pure step: the recorded rects,
// redact regions and pointer track go onto that side of each viewport, and a side recorded without them is cleared.
import path from 'node:path';
import { withCapturedCursor, type EvidenceContent } from './cursor';
import { withCapturedRect, withCapturedRedact } from './rects';
import type { RecordedSide } from './record';
import type { CaptureSide } from './types';

const SIDE_INDEX: Record<CaptureSide, number> = { before: 0, after: 1 };

// The recorded file as the side's `capture`, relative to the content file (so it follows --raw-dir); one already
// written is kept.
function withCapturedFile(
  content: EvidenceContent,
  item: RecordedSide,
  index: number,
  contentDir: string
): EvidenceContent {
  const copy = structuredClone(content);
  const side = copy.viewports.find((viewport) => viewport.name === item.viewport)?.sides[index];

  if (!side || side.capture) return content;

  side.capture = path.relative(contentDir, item.video).split(path.sep).join('/');

  return copy;
}

// A content file without viewports, or without a recorded viewport, fails here with a message, not a TypeError.
function assertRecordable(content: EvidenceContent, recorded: RecordedSide[]): void {
  // The parsed JSON may be anything, `null` included.
  const viewports: unknown = (content as { viewports?: unknown } | null)?.viewports;

  if (!Array.isArray(viewports)) {
    throw new Error('the content file has no viewports[]: start from the skeleton in the evidence skill');
  }

  const names = (viewports as ({ name?: unknown } | null)[]).map((viewport) => viewport?.name);
  const missing = recorded.find((item) => !names.includes(item.viewport));

  if (missing) throw new Error(`viewport "${missing.viewport}" is not in the content file's viewports[]`);
}

export function applyRecordedSides(
  content: EvidenceContent,
  recorded: RecordedSide[],
  options: { side: CaptureSide; focus?: 'zoom' | 'spotlight'; contentDir: string }
): EvidenceContent {
  const { side, focus, contentDir } = options;
  const index = SIDE_INDEX[side];

  assertRecordable(content, recorded);

  return recorded.reduce((current, item) => {
    const withRect = withCapturedRect(current, {
      viewport: item.viewport,
      side: index,
      rect: item.highlight ?? null,
      // The zoom or spotlight follows the after side only.
      focus: side === 'after' ? focus : undefined,
    });
    const withRedact = withCapturedRedact(withRect, { viewport: item.viewport, side: index, rects: item.redact });
    const withCapture = withCapturedFile(withRedact, item, index, contentDir);
    // Relative to the content file, which the CLI reads it against.
    const cursor = item.cursorFile ? path.relative(contentDir, item.cursorFile).split(path.sep).join('/') : null;

    return withCapturedCursor(withCapture, { viewport: item.viewport, side: index, cursor });
  }, content);
}

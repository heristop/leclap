// The pointer track of a capture: Playwright's screencast never paints the cursor, so the flow drives the mouse through
// this recorder, which logs every position it sets and every press, on the capture clock. The file it writes,
// `pr/raw/<viewport>-<side>.cursor.json`, is what the walkthrough draws the cursor from (docs/evidence-video.md).
//
//   { version: 1, size: [w, h], events: [{ t, x, y, type: 'move' | 'down' | 'up', kind? }] }
//
// `kind` is the page's own cursor under the pointer, written on the events where it changes: `hand` over a link (CSS
// `pointer`), `ibeam` over text (`text`, or `auto` in a field or on a glyph of selectable page text), the hands of a
// drag, the crosshair, the barred circle and the two resize arrows (KIND_OF_CSS), `arrow` for the rest. A walkthrough with `cursor.follow: "page"` switches its sprite there; it needs a page that can `evaluate`
// (Playwright's can).
//
// `t` is seconds since the recorder was created (create it right after `context.newPage()`, when the video starts),
// `x`/`y` are capture pixels: CSS pixels times the recording scale, as `captureRect` converts a box.
//
// The page types are structural: nothing here imports Playwright.
import {
  CURSOR_MAX_EVENTS,
  CURSOR_TRACK_VERSION,
  type CursorEvent,
  type CursorKind,
  type CursorTrack,
} from '@/schemas/layout-cursor.schemas';

export type { CursorKind };

export interface Point {
  x: number;
  y: number;
}

export interface PageCursor {
  cursor: string;
  editable: boolean;
  text?: boolean;
}

export interface CursorPage {
  mouse: { move(x: number, y: number): Promise<void>; down(): Promise<void>; up(): Promise<void> };
  waitForTimeout(ms: number): Promise<void>;
  evaluate?(fn: (point: Point) => PageCursor, point: Point): Promise<PageCursor>;
}

export interface Boxed {
  boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>;
}

export interface CursorRecorder {
  move(x: number, y: number, options?: { steps?: number }): Promise<void>;
  click(target: Point | Boxed, options?: { steps?: number; hold?: number }): Promise<void>;
  drag(from: Point | Boxed, to: Point | Boxed, options?: { steps?: number; hold?: number }): Promise<void>;
  track(): CursorTrack;
}

export interface EvidenceContent {
  // The sides and viewports are the content file's own JSON: the helpers only add and clear keys on them.
  viewports: { name: string; sides: Record<string, unknown>[]; [key: string]: unknown }[];
  [key: string]: unknown;
}

const DEFAULT_STEPS = 24;
const DEFAULT_HOLD = 90;

function round(value: number, digits: number): number {
  const unit = 10 ** digits;

  return Math.round(value * unit) / unit;
}

// The CSS cursors with a kind of their own; `auto` depends on what is under the pointer, any other is an arrow.
const KIND_OF_CSS = new Map<string, CursorKind>([
  ['pointer', 'hand'],
  ['text', 'ibeam'],
  ['vertical-text', 'ibeam'],
  ['grab', 'grab'],
  ['-webkit-grab', 'grab'],
  ['grabbing', 'grabbing'],
  ['-webkit-grabbing', 'grabbing'],
  ['crosshair', 'crosshair'],
  ['cell', 'crosshair'],
  ['not-allowed', 'not-allowed'],
  ['no-drop', 'not-allowed'],
  ['ew-resize', 'resize-x'],
  ['e-resize', 'resize-x'],
  ['w-resize', 'resize-x'],
  ['col-resize', 'resize-x'],
  ['ns-resize', 'resize-y'],
  ['n-resize', 'resize-y'],
  ['s-resize', 'resize-y'],
  ['row-resize', 'resize-y'],
]);

/**
 * The track kind of a computed CSS cursor; `editable` when the element under the pointer takes text, `text` when the
 * pointer is on a glyph of selectable page text (the browser shows an I-beam there while the cursor computes `auto`).
 */
export function cursorKindOf(cursor: string, editable: boolean, text = false): CursorKind {
  if (cursor === 'auto' && (editable || text)) return 'ibeam';

  return KIND_OF_CSS.get(cursor) ?? 'arrow';
}

/**
 * Runs in the page (Playwright serialises it, so it uses no outer name): the computed cursor of the element under a
 * viewport point, whether it takes text, and, for an `auto` cursor only, whether the point is on page text as a browser
 * hit-tests it: the caret lands in a non-blank text node of that element, selectable (`user-select` not `none`), outside
 * a link or a button, and one of the glyphs around the caret covers the point. A few DOM calls per logged move.
 */
export function pageCursorAt({ x, y }: Point): PageCursor {
  // The non-blank, selectable text node the caret lands in, inside `element`, with the caret offset; or null.
  // caretPositionFromPoint (Chromium 128, Firefox, Safari 18.2): an older page has none and records the arrow.
  function caretText(element: Element): { node: Text; offset: number } | null {
    const caret = typeof document.caretPositionFromPoint === 'function' ? document.caretPositionFromPoint(x, y) : null;
    const node = caret?.offsetNode;

    if (!caret || node?.nodeType !== 3 || (node as Text).data.trim() === '' || !element.contains(node)) {
      return null;
    }

    const parent = node.parentElement;

    return parent && getComputedStyle(parent).userSelect === 'none'
      ? null
      : { node: node as Text, offset: caret.offset };
  }

  // Whether a glyph on either side of the caret covers the point: the caret snaps to the nearest text even beside it.
  function onGlyph({ node, offset }: { node: Text; offset: number }): boolean {
    const range = document.createRange();
    range.setStart(node, Math.max(0, offset - 1));
    range.setEnd(node, Math.min(node.data.length, offset + 1));

    return [...range.getClientRects()].some(
      (box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    );
  }

  const element = document.elementFromPoint(x, y);

  if (!element) return { cursor: 'auto', editable: false, text: false };

  const field =
    'textarea,[contenteditable=""],[contenteditable="true"],input:not([type]),input[type=text],' +
    'input[type=search],input[type=email],input[type=url],input[type=tel],input[type=password],input[type=number]';
  const cursor = getComputedStyle(element).cursor;
  const editable = element.closest(field) !== null || (element as HTMLElement).isContentEditable;
  const plain =
    cursor === 'auto' && !editable && element.closest('a[href],button,[role="button"],[role="link"]') === null;
  const hit = plain ? caretText(element) : null;

  return { cursor, editable, text: hit !== null && onGlyph(hit) };
}

/** A pointer position in CSS px at `t` seconds as a track event in capture px (0.1 px, 1 ms). */
export function cursorEvent(t: number, x: number, y: number, type: 'move' | 'down' | 'up', scale: number): CursorEvent {
  return { t: round(t, 3), x: round(x * scale, 1), y: round(y * scale, 1), type };
}

/** The track file body for a capture of `size` ({ width, height }). */
export function cursorTrack(size: { width: number; height: number }, events: CursorEvent[]): CursorTrack {
  if (events.length > CURSOR_MAX_EVENTS) {
    throw new Error(
      `the pointer track has ${events.length} events, more than ${CURSOR_MAX_EVENTS}: record a shorter flow`
    );
  }

  return { version: CURSOR_TRACK_VERSION, size: [size.width, size.height], events };
}

async function centreOf(target: Point | Boxed): Promise<Point> {
  if (!('boundingBox' in target) || typeof target.boundingBox !== 'function') return target as Point;

  const box = await target.boundingBox();

  if (!box) throw new Error('the element to click is not on screen');

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Drives the page's mouse and logs it. `move(x, y, { steps })` glides in `steps` straight moves from the last position
 * (the first call sets the position in one move: the cursor appears there instead of flying in from 0, 0),
 * `click(target, { steps, hold })` glides to a point or to the centre of a locator, then presses for `hold` ms.
 * `drag(from, to, { steps, hold })` glides to `from`, presses, glides to `to` with the button held, and releases.
 * `track()` is the file body. Positions are CSS px; `scale` is capture px per CSS px.
 */
export function recordCursor(
  page: CursorPage,
  options: { size: { width: number; height: number }; scale?: number; now?: () => number }
): CursorRecorder {
  const { size, scale = 1, now = () => performance.now() } = options;
  const start = now();
  const events: CursorEvent[] = [];
  // Unknown until the flow first points somewhere: that first position is set, not glided to from the corner.
  let at: Point | null = null;
  // The last page cursor written: a kind goes on the events where it changes only.
  let shown: CursorKind | null = null;

  async function kindAt(point: Point): Promise<CursorKind | null> {
    if (typeof page.evaluate !== 'function') return null;

    const seen = await page.evaluate(pageCursorAt, point);

    return cursorKindOf(seen.cursor, seen.editable, seen.text === true);
  }

  async function log(type: 'move' | 'down' | 'up'): Promise<void> {
    const position = at as Point;
    const event = cursorEvent((now() - start) / 1000, position.x, position.y, type, scale);
    const kind = type === 'move' ? await kindAt(position) : null;

    if (kind && kind !== shown) {
      event.kind = kind;
      shown = kind;
    }

    events.push(event);
  }

  async function move(x: number, y: number, { steps = DEFAULT_STEPS }: { steps?: number } = {}): Promise<void> {
    const from = at ?? { x, y };
    const count = at ? Math.max(1, Math.round(steps)) : 1;

    const points = Array.from({ length: count }, (_, i) => ({
      x: from.x + ((x - from.x) * (i + 1)) / count,
      y: from.y + ((y - from.y) * (i + 1)) / count,
    }));

    // One step after the other: each is logged once the browser has applied it.
    await points.reduce(async (previous, point) => {
      await previous;
      await page.mouse.move(point.x, point.y);
      at = point;
      await log('move');
    }, Promise.resolve());
  }

  async function press(target: Point | Boxed, steps: number, hold: number): Promise<void> {
    const point = await centreOf(target);

    if (!at || point.x !== at.x || point.y !== at.y) await move(point.x, point.y, { steps });

    await page.mouse.down();
    await log('down');
    await page.waitForTimeout(hold);
  }

  async function release(): Promise<void> {
    await page.mouse.up();
    await log('up');
  }

  async function click(
    target: Point | Boxed,
    { steps = DEFAULT_STEPS, hold = DEFAULT_HOLD }: { steps?: number; hold?: number } = {}
  ): Promise<void> {
    await press(target, steps, hold);
    await release();
  }

  async function drag(
    from: Point | Boxed,
    to: Point | Boxed,
    { steps = DEFAULT_STEPS, hold = DEFAULT_HOLD }: { steps?: number; hold?: number } = {}
  ): Promise<void> {
    // Where it goes, read before the press: the drag may move the page under it.
    const end = await centreOf(to);

    await press(from, steps, hold);
    await move(end.x, end.y, { steps });
    await page.waitForTimeout(hold);
    await release();
  }

  return { move, click, drag, track: () => cursorTrack(size, events) };
}

/** Throws a plain error when the viewport has no such side (a walkthrough has one side: `before`). */
export function assertSide(content: EvidenceContent, viewportIndex: number, side: number): void {
  if (content.viewports[viewportIndex].sides[side]) return;

  throw new Error(
    `viewport ${content.viewports[viewportIndex].name} has no side ${side} (a walkthrough has one side: record \`before\`)`
  );
}

/** A copy of the content with the track path as viewports[name].sides[side].cursor; null clears it. */
export function withCapturedCursor(
  content: EvidenceContent,
  options: { viewport: string; side: number; cursor: string | null }
): EvidenceContent {
  const { viewport, side, cursor } = options;
  const index = content.viewports.findIndex((item) => item.name === viewport);

  if (index === -1) throw new Error(`pr/content.json has no viewport named ${viewport}`);

  assertSide(content, index, side);

  const copy = structuredClone(content);
  const target = copy.viewports[index].sides[side];

  if (cursor === null) {
    delete target.cursor;

    return copy;
  }

  target.cursor = cursor;

  return copy;
}

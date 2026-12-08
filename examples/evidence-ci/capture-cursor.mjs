// Deprecated since @leclap/cli 0.9.0: use `leclap capture` / `leclap attach`; this file is removed in the next minor.
// The pointer track of a capture: Playwright's screencast never paints the cursor, so the flow drives the mouse through
// this recorder, which logs every position it sets and every press, on the capture clock. The file it writes,
// `pr/raw/<viewport>-<side>.cursor.json`, is what the walkthrough draws the cursor from (docs/evidence-video.md).
//
//   { version: 1, size: [w, h], events: [{ t, x, y, type: 'move' | 'down' | 'up', kind? }] }
//
// `kind` is the page's own cursor under the pointer, written on the events where it changes: `hand` over a link (CSS
// `pointer`), `ibeam` over text (`text`, or `auto` in a field or on a glyph of selectable page text), `arrow` for the
// rest. A walkthrough with
// `cursor.follow: "page"` switches its sprite there; it needs a page that can `evaluate` (Playwright's can).
//
// `t` is seconds since the recorder was created (create it right after `context.newPage()`, when the video starts),
// `x`/`y` are capture pixels: CSS pixels times the recording scale, as `captureRect` converts a box.

export const CURSOR_TRACK_VERSION = 1;

const MAX_EVENTS = 5000;
const DEFAULT_STEPS = 24;
const DEFAULT_HOLD = 90;

function round(value, digits) {
  const unit = 10 ** digits;

  return Math.round(value * unit) / unit;
}

/**
 * The track kind of a computed CSS cursor; `editable` when the element under the pointer takes text, `text` when the
 * pointer is on a glyph of selectable page text (the browser shows an I-beam there while the cursor computes `auto`).
 */
export function cursorKindOf(cursor, editable, text = false) {
  if (cursor === 'pointer') return 'hand';

  if (cursor === 'text' || cursor === 'vertical-text' || (cursor === 'auto' && (editable || text))) return 'ibeam';

  return 'arrow';
}

/**
 * Runs in the page (Playwright serialises it, so it uses no outer name): the computed cursor of the element under a
 * viewport point, whether it takes text, and, for an `auto` cursor only, whether the point is on page text as a browser
 * hit-tests it: the caret lands in a non-blank text node of that element, selectable (`user-select` not `none`), outside
 * a link or a button, and one of the glyphs around the caret covers the point. A few DOM calls per logged move.
 */
export function pageCursorAt({ x, y }) {
  // The non-blank, selectable text node the caret lands in, inside `element`, with the caret offset; or null.
  // caretPositionFromPoint (Chromium 128, Firefox, Safari 18.2): an older page has none and records the arrow.
  function caretText(element) {
    const caret = typeof document.caretPositionFromPoint === 'function' ? document.caretPositionFromPoint(x, y) : null;
    const node = caret?.offsetNode;

    if (node?.nodeType !== 3 || node.data.trim() === '' || !element.contains(node)) return null;

    return getComputedStyle(node.parentElement).userSelect === 'none' ? null : { node, offset: caret.offset };
  }

  // Whether a glyph on either side of the caret covers the point: the caret snaps to the nearest text even beside it.
  function onGlyph({ node, offset }) {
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
  const editable = element.closest(field) !== null || element.isContentEditable === true;
  const plain =
    cursor === 'auto' && !editable && element.closest('a[href],button,[role="button"],[role="link"]') === null;
  const hit = plain ? caretText(element) : null;

  return { cursor, editable, text: hit !== null && onGlyph(hit) };
}

/** A pointer position in CSS px at `t` seconds as a track event in capture px (0.1 px, 1 ms). */
export function cursorEvent(t, x, y, type, scale) {
  return { t: round(t, 3), x: round(x * scale, 1), y: round(y * scale, 1), type };
}

/** The track file body for a capture of `size` ({ width, height }). */
export function cursorTrack(size, events) {
  if (events.length > MAX_EVENTS) {
    throw new Error(`the pointer track has ${events.length} events, more than ${MAX_EVENTS}: record a shorter flow`);
  }

  return { version: CURSOR_TRACK_VERSION, size: [size.width, size.height], events };
}

async function centreOf(target) {
  if (typeof target.boundingBox !== 'function') return target;

  const box = await target.boundingBox();

  if (!box) throw new Error('the element to click is not on screen');

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Drives the page's mouse and logs it. `move(x, y, { steps })` glides in `steps` straight moves from the last position
 * (the first call sets the position in one move: the cursor appears there instead of flying in from 0, 0), `click(target, { steps, hold })` glides to a point or to the centre of a locator, then
 * presses for `hold` ms. `track()` is the file body. Positions are CSS px; `scale` is capture px per CSS px.
 */
export function recordCursor(page, { size, scale = 1, now = () => performance.now() }) {
  const start = now();
  const events = [];
  // Unknown until the flow first points somewhere: that first position is set, not glided to from the corner.
  let at = null;
  // The last page cursor written: a kind goes on the events where it changes only.
  let shown = null;

  async function kindAt(point) {
    if (typeof page.evaluate !== 'function') return null;

    const seen = await page.evaluate(pageCursorAt, point);

    return cursorKindOf(seen.cursor, seen.editable, seen.text === true);
  }

  async function log(type) {
    const event = cursorEvent((now() - start) / 1000, at.x, at.y, type, scale);
    const kind = type === 'move' ? await kindAt(at) : null;

    if (kind && kind !== shown) {
      event.kind = kind;
      shown = kind;
    }

    events.push(event);
  }

  async function move(x, y, { steps = DEFAULT_STEPS } = {}) {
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

  async function click(target, { steps = DEFAULT_STEPS, hold = DEFAULT_HOLD } = {}) {
    const point = await centreOf(target);

    if (point.x !== at?.x || point.y !== at?.y) await move(point.x, point.y, { steps });

    await page.mouse.down();
    await log('down');
    await page.waitForTimeout(hold);
    await page.mouse.up();
    await log('up');
  }

  return { move, click, track: () => cursorTrack(size, events) };
}

/** A copy of the content with the track path as viewports[name].sides[side].cursor; null clears it. */
export function withCapturedCursor(content, { viewport, side, cursor }) {
  const index = content.viewports.findIndex((item) => item.name === viewport);

  if (index === -1) throw new Error(`pr/content.json has no viewport named ${viewport}`);

  const copy = structuredClone(content);
  const target = copy.viewports[index].sides[side];

  if (cursor === null) {
    delete target.cursor;

    return copy;
  }

  target.cursor = cursor;

  return copy;
}

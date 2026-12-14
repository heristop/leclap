// Measure a walkthrough step's focus from a settled Playwright locator, in capture pixels.
//
//   import { createFocusLog } from './measure-focus.mjs';
//   const log = createFocusLog('pr/focus.json');
//   await log.measure(ctx.viewport.name, 0, page.getByRole('region', { name: 'History' }), page);
//   log.clear(ctx.viewport.name, 1); // this step points at nothing: the whole capture shows
//   log.save();
//
// Then `node apply-focus.mjs --content pr/content.json --focus pr/focus.json` writes the rects into the content file.
// Self-contained: it imports nothing, so it can be copied next to a flow file as is.
import { readFileSync, existsSync, writeFileSync } from 'node:fs';

const DEFAULT_PADDING = 8;

function outwards(box, padding, scale) {
  return {
    left: Math.floor((box.x - padding) * scale),
    top: Math.floor((box.y - padding) * scale),
    right: Math.ceil((box.x + box.width + padding) * scale),
    bottom: Math.ceil((box.y + box.height + padding) * scale),
  };
}

/**
 * A Playwright bounding box (CSS px) as the focus rect of a step, in capture pixels: padded, rounded outwards
 * (x, y floored, right and bottom ceiled), multiplied by `scale` (recording size over viewport size) and clipped to
 * `capture`. Throws when nothing of the box is left on the recording.
 */
export function focusRect(box, { padding = DEFAULT_PADDING, scale = 1, capture } = {}) {
  const edges = outwards(box, padding, scale);
  const x = Math.max(0, edges.left);
  const y = Math.max(0, edges.top);
  const limit = capture ?? { width: Infinity, height: Infinity };
  const w = Math.min(limit.width, edges.right) - x;
  const h = Math.min(limit.height, edges.bottom) - y;

  if (w >= 1 && h >= 1) return { x, y, w, h };

  const size = Number.isFinite(limit.width) ? ` ${limit.width}x${limit.height}` : '';

  throw new Error(
    `the target is off-screen: its box (${box.x}, ${box.y}, ${box.width}x${box.height}) leaves nothing on the${size} recording. Scroll it into view before measuring.`
  );
}

/** Runs in the page: resolves with the element's box once it held still for `frames` frames, or { unstable }. */
function observe(element, { frames: wanted, budget }) {
  const end = performance.now() + budget;

  function read() {
    const { x, y, width, height } = element.getBoundingClientRect();

    return { x, y, width, height };
  }

  function same(a, b) {
    return ['x', 'y', 'width', 'height'].every((key) => Math.abs(a[key] - b[key]) < 0.01);
  }

  function animating() {
    return document.getAnimations().some((animation) => {
      const timing = animation.effect?.getComputedTiming();

      return animation.playState === 'running' && Boolean(timing) && Number.isFinite(timing.endTime);
    });
  }

  return new Promise((resolve) => {
    let last = read();
    let steady = 0;

    function tick() {
      const now = read();

      steady = !animating() && same(now, last) ? steady + 1 : 0;
      last = now;

      if (steady >= wanted) {
        resolve({ box: now, viewport: { width: innerWidth, height: innerHeight } });

        return;
      }

      if (performance.now() > end) {
        resolve({ unstable: true });

        return;
      }

      requestAnimationFrame(tick);
    }

    requestAnimationFrame(tick);
  });
}

/** Resolves once the locator has exactly one visible match; throws on several, or on none by the deadline. */
async function waitForOne(locator, page, { deadline, timeoutMs }) {
  const count = await locator.count();

  if (count > 1) {
    throw new Error(
      `the locator matches ${count} elements: narrow it to the one panel to point at (getByRole with a name, or a test id)`
    );
  }

  if (count === 1 && (await locator.isVisible())) return;

  if (Date.now() > deadline) {
    throw new Error(
      `no visible element matches the locator after ${timeoutMs} ms: check it, and wait for the content to load before measuring`
    );
  }

  await page.waitForTimeout(50);

  return waitForOne(locator, page, { deadline, timeoutMs });
}

/**
 * The box of the locator once it has settled, in CSS px. Waits for fonts, requires exactly one visible match, waits
 * for the page's finite animations and transitions to end, then returns when the box is unchanged over `frames`
 * consecutive animation frames. Throws on a missing, ambiguous, unstable or viewport-filling target.
 *
 * Wait for the content you care about first (`await page.getByText('Order 6').waitFor()`): a locator that already
 * matches a loading state settles on it.
 */
export async function settledBox(locator, page, { timeoutMs = 3000, frames = 3 } = {}) {
  const deadline = Date.now() + timeoutMs;

  await page.evaluate(() => document.fonts.ready);
  await waitForOne(locator, page, { deadline, timeoutMs });

  const result = await locator.evaluate(observe, { frames, budget: Math.max(200, deadline - Date.now()) });

  if (result.unstable) {
    throw new Error(
      `the target did not settle within ${timeoutMs} ms: its box or an animation kept changing. Wait for the transition to end, or pause the motion, before measuring.`
    );
  }

  const { box, viewport } = result;

  if (box.width < viewport.width - 1 || box.height < viewport.height - 1) return box;

  throw new Error(
    `the target fills the viewport (${viewport.width}x${viewport.height}): point at the visible panel, not its backdrop or full-screen wrapper`
  );
}

/**
 * The focus rects of a capture run, per viewport and step: { "<viewport>": { "<step>": rect | null } }. `save()` merges
 * into the file, so each viewport's run only replaces its own entries.
 */
export function createFocusLog(file) {
  const entries = {};

  function put(viewport, step, value) {
    entries[viewport] ??= {};
    entries[viewport][String(step)] = value;
  }

  return {
    async measure(viewport, step, locator, page, options = {}) {
      const size = page.viewportSize();
      const scale = options.scale ?? 1;
      const capture =
        options.capture ?? (size ? { width: size.width * scale, height: size.height * scale } : undefined);
      const box = await settledBox(locator, page, options);
      const rect = focusRect(box, { ...options, scale, capture });

      put(viewport, step, rect);

      return rect;
    },
    clear(viewport, step) {
      put(viewport, step, null);
    },
    save() {
      const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};

      for (const [viewport, steps] of Object.entries(entries)) saved[viewport] = { ...saved[viewport], ...steps };

      writeFileSync(file, `${JSON.stringify(saved, null, 2)}\n`);
    },
  };
}

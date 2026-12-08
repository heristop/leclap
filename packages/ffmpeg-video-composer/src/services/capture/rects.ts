// Pure helpers that turn a Playwright bounding box into the rect a content file takes.
import { assertSide, type EvidenceContent } from './cursor';

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CaptureRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAX_REDACT = 8;

function viewportIndex(content: EvidenceContent, viewport: string): number {
  const index = content.viewports.findIndex((item) => item.name === viewport);

  if (index === -1) throw new Error(`pr/content.json has no viewport named ${viewport}`);

  return index;
}

/** A Playwright bounding box (CSS px) as a capture rect: x, y floored, right and bottom edges ceiled, times scale. */
export function captureRect(box: BoundingBox, scale: number): CaptureRect {
  const x = Math.floor(box.x * scale);
  const y = Math.floor(box.y * scale);

  return { x, y, w: Math.ceil((box.x + box.width) * scale) - x, h: Math.ceil((box.y + box.height) * scale) - y };
}

/**
 * A copy of the content with the rect as viewports[name].sides[side].highlight, and as the viewport's zoom or
 * spotlight when focus is given. A null rect clears that side's highlight, so a run without a highlight leaves no
 * rect from an earlier run.
 */
export function withCapturedRect(
  content: EvidenceContent,
  options: { viewport: string; side: number; rect: CaptureRect | null; focus?: 'zoom' | 'spotlight' }
): EvidenceContent {
  const { viewport, side, rect, focus } = options;
  const index = viewportIndex(content, viewport);

  assertSide(content, index, side);

  const copy = structuredClone(content);
  const target = copy.viewports[index];

  if (rect === null) {
    delete target.sides[side].highlight;

    return copy;
  }

  target.sides[side].highlight = rect;

  if (focus) target[focus] = rect;

  return copy;
}

/**
 * The redact rects of the boxes, in capture pixels and clamped to the capture. A box fully off the capture is
 * dropped with a warning (nothing of it is visible). More than 8 regions throw: the recording must fail rather
 * than leave a secret unredacted.
 */
export function redactRects(
  boxes: BoundingBox[],
  scale: number,
  capture: { width: number; height: number },
  selectors: string[] = []
): { rects: CaptureRect[]; warnings: string[] } {
  const warnings: string[] = [];
  const inside: CaptureRect[] = [];

  for (const box of boxes) {
    const rect = captureRect(box, scale);
    const x = Math.max(0, rect.x);
    const y = Math.max(0, rect.y);
    const w = Math.min(capture.width, rect.x + rect.w) - x;
    const h = Math.min(capture.height, rect.y + rect.h) - y;

    if (w > 0 && h > 0) inside.push({ x, y, w, h });

    if (w <= 0 || h <= 0) warnings.push(`a redact box is off the ${capture.width}×${capture.height} capture: dropped`);
  }

  if (inside.length > MAX_REDACT) {
    throw new Error(
      `${inside.length} regions match ${selectors.join(', ')}, but redact takes ${MAX_REDACT}: narrow the selector or split the rects across runs`
    );
  }

  return { rects: inside, warnings };
}

/**
 * The redact rects of every selector's boxes (`[{ selector, boxes }]`, one entry per selector). Each selector must
 * leave at least one box inside the capture: one that matched nothing visible throws, naming it, because a typo
 * in one selector would otherwise record a capture with that secret in clear.
 */
export function redactMatches(
  matches: { selector: string; boxes: BoundingBox[] }[],
  scale: number,
  capture: { width: number; height: number }
): { rects: CaptureRect[]; warnings: string[] } {
  const selectors = matches.map((match) => match.selector);
  const results = matches.map((match) => ({ selector: match.selector, ...redactRects(match.boxes, scale, capture) }));
  const empty = results.filter((result) => result.rects.length === 0).map((result) => result.selector);

  if (empty.length > 0) throw new Error(`EVIDENCE_REDACT matched nothing visible in the capture: ${empty.join(', ')}`);

  const rects = results.flatMap((result) => result.rects);

  if (rects.length > MAX_REDACT) {
    throw new Error(
      `${rects.length} regions match ${selectors.join(', ')}, but redact takes ${MAX_REDACT}: narrow the selector or split the rects across runs`
    );
  }

  return { rects, warnings: results.flatMap((result) => result.warnings) };
}

/**
 * A copy of the content with the rects as viewports[name].sides[side].redact. No rects clears that side's list, so a
 * run without EVIDENCE_REDACT leaves nothing from an earlier run.
 */
export function withCapturedRedact(
  content: EvidenceContent,
  options: { viewport: string; side: number; rects: CaptureRect[] }
): EvidenceContent {
  const { viewport, side, rects } = options;
  const index = viewportIndex(content, viewport);

  assertSide(content, index, side);

  const copy = structuredClone(content);
  const target = copy.viewports[index].sides[side];

  if (rects.length === 0) {
    delete target.redact;

    return copy;
  }

  target.redact = rects;

  return copy;
}

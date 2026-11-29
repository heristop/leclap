// Pure helpers that turn a Playwright bounding box into the rect `pr/content.json` takes.

/** A Playwright bounding box (CSS px) as a capture rect: x, y floored, right and bottom edges ceiled, times scale. */
export function captureRect(box, scale) {
  const x = Math.floor(box.x * scale);
  const y = Math.floor(box.y * scale);

  return { x, y, w: Math.ceil((box.x + box.width) * scale) - x, h: Math.ceil((box.y + box.height) * scale) - y };
}

/** A copy of the content with the rect as viewports[name].sides[side].highlight, and as the viewport's zoom or spotlight when focus is given.
 * A null rect clears that side's highlight, so a run without a highlight leaves no rect from an earlier run. */
export function withCapturedRect(content, { viewport, side, rect, focus }) {
  const index = content.viewports.findIndex((item) => item.name === viewport);

  if (index === -1) throw new Error(`pr/content.json has no viewport named ${viewport}`);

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

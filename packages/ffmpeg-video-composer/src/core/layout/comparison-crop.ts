// The close-up of a comparison pane (`panes[].crop`): the region it names, grown to the shape of the pane so the picture
// fills it, and kept inside the capture. Even on every side: FFmpeg's crop rounds an odd offset down for 4:2:0 video.

import { even, type Rect, type Size } from './comparison-geometry';

function evenUp(value: number): number {
  return Math.ceil(value / 2) * 2;
}

// Even start of a window of `length` centred on the region, inside `room`.
function startOf(from: number, length: number, size: number, room: number): number {
  return Math.max(0, even(Math.min(from + (length - size) / 2, room - size)));
}

/** The window of the capture the pane shows. Without a known capture size the region is only brought to even sides. */
export function cropWindow(crop: Rect, pane: Size, capture: Size | null): Rect {
  const region = { x: even(crop.x), y: even(crop.y), w: evenUp(crop.w), h: evenUp(crop.h) };

  if (!capture) return region;

  const aspect = pane.w / pane.h;
  const w = Math.min(even(capture.w), Math.max(region.w, evenUp(region.h * aspect)));
  const h = Math.min(even(capture.h), Math.max(region.h, evenUp(region.w / aspect)));

  return { x: startOf(crop.x, crop.w, w, capture.w), y: startOf(crop.y, crop.h, h, capture.h), w, h };
}

/** Whether the window has the shape of the pane, give or take its even sides: it then fills the pane, without a bar. */
export function fillsPane(window: Size, pane: Size): boolean {
  return Math.abs(window.w * pane.h - window.h * pane.w) <= 2 * Math.max(pane.w, pane.h);
}

/**
 * The share of the render pane's cover range over which the two panes of the template composite close their gap:
 * from the pane's top edge entering at the bottom of the viewport to 32% of the way across. composite-join.css
 * gives the view timeline the same range (`cover 0% cover 32%`), so both drivers join at the same scroll.
 */
export const JOIN_RANGE = 0.32;

/** The join's progress, 0 (apart) to 1 (joined), from the render pane's box and the viewport's height. */
export const joinProgress = (pane: { top: number; height: number }, viewport: number): number => {
  const cover = (viewport - pane.top) / (viewport + pane.height);

  return Math.min(1, Math.max(0, cover / JOIN_RANGE));
};

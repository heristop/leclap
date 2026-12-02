// When a use-case card may play its animated preview (use-case-previews.ts). The still poster is all a card
// loads; the preview is a second, animated image fetched only once the card is the one playing.

export type PreviewMode = 'off' | 'pointer' | 'scroll';

/**
 * How the cards choose the one that plays: they take turns on their own wherever they are in view, a hovering
 * pointer can also hold one ('pointer'), a touch screen only takes turns ('scroll'), and nothing plays for a
 * visitor who asked for less motion or for less data.
 */
export const previewMode = ({
  reducedMotion,
  saveData,
  hover,
}: {
  reducedMotion: boolean;
  saveData: boolean;
  hover: boolean;
}): PreviewMode => {
  if (reducedMotion || saveData) return 'off';

  return hover ? 'pointer' : 'scroll';
};

/**
 * The card whose turn comes next: the first card in view after the current one, in the grid's order,
 * wrapping round. Only ever one, so a row of cards takes turns instead of all decoding at once.
 */
export const nextPreview = (
  order: readonly string[],
  visible: ReadonlySet<string>,
  current: string | null
): string | null => {
  const from = current === null ? -1 : order.indexOf(current);
  const turn = [...order.slice(from + 1), ...order.slice(0, from + 1)];

  return turn.find((id) => visible.has(id)) ?? null;
};

/** The cards mostly in view after a batch of observer entries, as a new set. */
export const mostlyVisible = (
  seen: ReadonlySet<string>,
  changes: readonly { id: string; visible: boolean }[]
): Set<string> => {
  const next = new Set(seen);

  for (const { id, visible } of changes) {
    next.delete(id);

    if (visible) next.add(id);
  }

  return next;
};

/** The card that plays: the one the visitor holds (pointer resting on it, or keyboard focus), else the turn's. */
export const shownPreview = (held: string | null, turn: string | null): string | null => held ?? turn;

/**
 * On a phone the cards run as one strip, and the card nearest the strip's centre is the one in front of the
 * visitor: the earlier one on a tie, none for an empty strip. `left` is measured in the same frame for both.
 */
export const centredCard = (
  cards: readonly { id: string; left: number; width: number }[],
  strip: { left: number; width: number }
): string | null => {
  const centre = strip.left + strip.width / 2;
  let nearest: string | null = null;
  let distance = Infinity;

  for (const { id, left, width } of cards) {
    const away = Math.abs(left + width / 2 - centre);

    if (away >= distance) continue;

    nearest = id;
    distance = away;
  }

  return nearest;
};

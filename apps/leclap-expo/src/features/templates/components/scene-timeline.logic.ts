// Which scene the timeline strip marks active while the editor scrolls: the last scene card whose top
// has reached the top of the viewport (plus a small lead, so a card counts once its header is in view).
// `tops` are the cards' offsets in the scroll content; unmeasured cards are skipped.
export function activeSceneIndex(tops: readonly (number | undefined)[], scrollY: number, lead: number): number {
  let active = 0;

  for (const [i, top] of tops.entries()) {
    if (top !== undefined && top <= scrollY + lead) active = i;
  }

  return active;
}

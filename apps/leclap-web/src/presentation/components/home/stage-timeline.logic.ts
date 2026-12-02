/** One stop on a pinned stage's timeline: where it starts on the stage's progress (0..1) and what it shows. */
export interface Notch {
  id: string;
  at: number;
  label: string;
}

/** The notch a progress is in: the last one at or before it, the first below them all (and for NaN). */
export const notchAt = (notches: readonly Notch[], progress: number): string => {
  const first = notches[0]?.id ?? '';

  if (Number.isNaN(progress)) return first;

  return notches.findLast(({ at }) => at <= progress)?.id ?? first;
};

/** The share of the stage a notch spans: from its start to the next notch's, the last to the end. */
export const notchSpan = (notches: readonly Notch[], index: number): { from: number; to: number } => ({
  from: notches[index]?.at ?? 0,
  to: notches[index + 1]?.at ?? 1,
});

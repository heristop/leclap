/**
 * The tab a key moves a segmented control to: the arrows step one tab and wrap at both ends, Home and End jump to
 * the ends. Null for any other key, which the control leaves to the browser.
 */
export const steppedIndex = (index: number, count: number, key: string): number | null => {
  const last = count - 1;

  if (key === 'Home') return 0;

  if (key === 'End') return last;

  if (key === 'ArrowRight') return index === last ? 0 : index + 1;

  if (key === 'ArrowLeft') return index === 0 ? last : index - 1;

  return null;
};

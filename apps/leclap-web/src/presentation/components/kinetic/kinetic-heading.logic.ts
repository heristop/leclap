// Pure alignment mapping for KineticHeading — no React, so it unit-tests cleanly.

export type HeadingAlign = 'left' | 'center' | 'responsive';

// Map an alignment intent to the `text-*` utilities (the words flow inline). `responsive` centres on mobile
// and switches to left-aligned at `lg+` (the `text-center lg:text-left` case) without breaking the existing
// `left`/`center` callers.
export const alignText = (align: HeadingAlign): string => {
  if (align === 'center') return 'text-center';

  if (align === 'responsive') return 'text-center lg:text-left';

  return 'text-left';
};

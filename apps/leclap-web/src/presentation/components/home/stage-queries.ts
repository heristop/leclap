// When the landing's scroll stages pin and when they lay out wide, named once. The stylesheets say the same with
// `@media (min-width: 64rem)` and `@media (min-height: 37.5rem)`; this module is what the components read.

/** Wide enough for the frame and the file side by side. */
export const STAGE_WIDE = '(min-width: 64rem)';
/** Tall enough to hold a pinned stage under the header: 600 px. */
export const STAGE_TALL = '(min-height: 37.5rem)';

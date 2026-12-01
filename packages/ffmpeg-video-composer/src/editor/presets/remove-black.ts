// removeBlack (inputs[].options.removeBlack, global.animations[].removeBlack): light on black over the picture.
// The layer is screen-blended (layer-blend.ts): black adds nothing, light adds to the picture, and a soft glow
// fades into the footage with no rim. Where the blend filter is missing the black is keyed out instead
// (colorkey, in every build): a hard threshold, so a soft glow keeps a dark rim, but never an opaque box.

/** Similarity and softness of the fallback key: wide enough for H.264's lifted blacks. */
export const REMOVE_BLACK_KEY = 'colorkey=black:0.2:0.3';

export const REMOVE_BLACK_FALLBACK_WARNING =
  '[blend_unavailable] removeBlack needs the blend filter, absent from this FFmpeg build: the black is keyed out ' +
  'with colorkey instead (a soft glow keeps a dark rim)';

/** Keys black out of a leg's filters, in place: after a leading frame-rate conform, ahead of everything else. */
export function keyBlackLeg(legFilters: string[]): void {
  legFilters.splice(legFilters[0]?.startsWith('fps=') ? 1 : 0, 0, 'format=rgba', REMOVE_BLACK_KEY);
}

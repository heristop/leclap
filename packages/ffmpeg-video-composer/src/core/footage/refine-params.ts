// The tuning of the hesitation cuts, apart from the planner that uses it (filler-refine.ts): a pin is checked against
// it on every render, and the planner loads only when a take is looked at again.

export interface RefineParams {
  /** Seconds searched on each side of a hint for the voiced stretch. */
  search: number;
  /** Seconds kept between a cut and the neighbouring real words. */
  margin: number;
  /** Shortest voiced stretch (seconds) that counts as a hesitation. */
  minLength: number;
  /** Longest one; a longer stretch is speech, not a hesitation. */
  maxLength: number;
  /** A frame is voiced within this many dB of the loudest frame near the hint. */
  relativeDb: number;
  /** Frames quieter than this (dBFS) are never voiced. */
  floorDb: number;
  /** Dips shorter than this (seconds) stay inside the stretch. */
  bridge: number;
  /** A frame this many dB above the hint's own level is a louder word, never part of the hesitation. */
  ceilingDb: number;
  /** One side of a cut must differ from the stretch's peak by this many dB, or the join lands in running speech. */
  dipDb: number;
  /** A frame this many dB under the clip's speech is breath or room, never voice. */
  speechDb: number;
  /** How far under both sides a frame must be to part a hesitation from the word next to it (dB). */
  partDb: number;
  /** Share of a hesitation's frames that must have a pitch. */
  pitchedShare: number;
  /** Seconds an edge may move into a neighbouring word whose time is off. */
  reach: number;
}

export const REFINE_DEFAULTS: RefineParams = {
  search: 0.35,
  margin: 0.03,
  minLength: 0.08,
  maxLength: 1.2,
  relativeDb: 15,
  floorDb: -55,
  bridge: 0.03,
  ceilingDb: 12,
  dipDb: 6,
  speechDb: 20,
  partDb: 8,
  pitchedShare: 0.5,
  reach: 0.45,
};

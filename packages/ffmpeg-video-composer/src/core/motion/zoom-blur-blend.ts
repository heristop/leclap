// How the zoom blur's copies are weighted (shared by the fx primitive and the transition).
//
// The picture is blended with its zoomed copies one by one: `blend=all_mode=normal:all_opacity=o` keeps the
// FIRST input (the picture accumulated so far) at weight `o` and gives the second (the new copy) `1 - o`. A
// running mean of the picture and its copies therefore needs `o = total before / total after`, which is close
// to 1; the opacity 1 / (k + 1) the first version wrote is the new copy's weight, so each copy buried the
// mean (the last one took 75 %) and the hit read as a crisp zoom, not a streak.
//
// The sharp picture weighs BASE_WEIGHT and copy k falls from NEAR_WEIGHT (nearest the picture) to FAR_WEIGHT
// (the outermost): the picture stays recognisable and the ghosts trail off along the streak.

/** Weight of the sharp picture. */
const BASE_WEIGHT = 2;
/** Weight of the copy nearest to the picture, and of the outermost one. */
const NEAR_WEIGHT = 1.6;
const FAR_WEIGHT = 0.6;

function copyWeight(k: number, samples: number): number {
  if (samples < 2) return NEAR_WEIGHT;

  return NEAR_WEIGHT + ((FAR_WEIGHT - NEAR_WEIGHT) * (k - 1)) / (samples - 1);
}

/** The `all_opacity` of the blend of copy k (1-based), for k = 1..samples, written to four decimals. */
export function zoomBlurOpacities(samples: number): number[] {
  let total = BASE_WEIGHT;

  return Array.from({ length: samples }, (_, i) => {
    const before = total;

    total += copyWeight(i + 1, samples);

    return Number((before / total).toFixed(4));
  });
}

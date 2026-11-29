// Which of a template's own faces (`global.fonts`) a drawn text asks for. Drawn text (drawtext labels,
// kinetic text, captions) names a font by registry id, file, or `{ family, weight?, style? }`; a family the
// template declares wins over a registry id of the same name, as it does for HTML layers.

import { DEFAULT_FONT_WEIGHT, isFontRef, type FontInput } from './fonts';
import type { CustomFontFace } from './html/template-fonts';

/** A declared face, loaded and staged: `file` is the bare name the build's fonts dir holds it under. */
export interface StagedFace {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  file: string;
}

/** A loaded face as drawn text selects it: an undeclared weight counts as 400, an undeclared style as upright. */
export function stagedFace(face: CustomFontFace): StagedFace {
  return {
    family: face.family,
    weight: face.weight ?? DEFAULT_FONT_WEIGHT,
    style: face.style ?? 'normal',
    file: face.file,
  };
}

function nearest(faces: readonly StagedFace[], weight: number): StagedFace {
  return faces.reduce((best, face) => {
    const gap = Math.abs(face.weight - weight);
    const bestGap = Math.abs(best.weight - weight);

    if (gap !== bestGap) return gap < bestGap ? face : best;

    return face.weight < best.weight ? face : best;
  });
}

/**
 * The staged file of the declared face a font names: the exact weight, else the nearest (the lighter on a
 * tie), within the asked style when the family has it. Null when the font names no declared family, so the
 * registry resolves it as before.
 */
export function pickTemplateFont(font: FontInput | undefined, faces: readonly StagedFace[]): string | null {
  if (font === undefined || faces.length === 0) return null;

  const want = isFontRef(font) ? font : { family: font };
  const family = want.family.trim().toLowerCase();
  const ofFamily = faces.filter((face) => face.family.trim().toLowerCase() === family);

  if (ofFamily.length === 0) return null;

  const style = 'style' in want && want.style === 'italic' ? 'italic' : 'normal';
  const ofStyle = ofFamily.filter((face) => face.style === style);
  const weight = 'weight' in want && typeof want.weight === 'number' ? want.weight : DEFAULT_FONT_WEIGHT;

  return nearest(ofStyle.length > 0 ? ofStyle : ofFamily, weight).file;
}

import DefaultConfig from '@/core/default.config';
import { isBaseFormat } from '@/core/aspect';
import { effectiveOrientation } from '@/core/platforms';
import { resolutionScale } from '@/core/resolution';
import type { Canvas } from './geometry-types';

// From the engine's own scale constants; portrait is the landscape preset transposed, exactly what
// TemplateDirector does with `DefaultConfig.SCALE`.
function canvasFromScale(scale: string, transpose = false): Canvas {
  const [width, height] = scale.split(':').map(Number);

  return transpose ? { width: height, height: width } : { width, height };
}

const CANVASES: Record<string, Canvas> = {
  landscape: canvasFromScale(DefaultConfig.SCALE),
  portrait: canvasFromScale(DefaultConfig.SCALE, true),
  square: canvasFromScale(DefaultConfig.SQUARE_SCALE),
};

// `Object.hasOwn`: a plain object inherits truthy `toString`/`constructor`, so `??` never falls back.
// `resolution` is `global.resolution`: the frame the build renders (1080p landscape is 1920x1080).
export function canvasFor(orientation: string | undefined, resolution?: string): Canvas {
  const key = orientation ?? 'landscape';

  if (!isBaseFormat(key) || resolution !== undefined) return canvasFromScale(resolutionScale(key, resolution));

  return Object.hasOwn(CANVASES, key) ? CANVASES[key] : CANVASES.landscape;
}

/** The canvas a descriptor's `global` renders on: its orientation, else its platform's. */
export function canvasOfGlobal(
  global: { orientation?: string; platform?: string; resolution?: string } | undefined
): Canvas {
  return canvasFor(effectiveOrientation(global), global?.resolution);
}

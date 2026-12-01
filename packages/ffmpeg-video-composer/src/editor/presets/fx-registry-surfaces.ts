// The surface fx primitives (they rework the pixels inside the target), one line each; fx-registry.ts spreads
// them in so its own import list stays short. The order follows FX_PRIMITIVES (schemas/fx-primitives.schemas.ts).

import type { FxEffect } from './fx-kit';
import { GLASS } from './fx-glass';
import { RESOLVE } from './fx-resolve';
import { CHROMATIC } from './fx-chromatic';
import { MOSAIC } from './fx-mosaic';
import { ZOOM_BLUR } from './fx-zoom-blur';
import { MIRROR } from './fx-mirror';
import { FISHEYE } from './fx-fisheye';
import { ECHO } from './fx-echo';

type SurfaceEffectName = 'glass' | 'resolve' | 'chromatic' | 'mosaic' | 'zoom-blur' | 'mirror' | 'fisheye' | 'echo';

export const SURFACE_EFFECTS: { readonly [N in SurfaceEffectName]: FxEffect<N> } = {
  glass: GLASS,
  resolve: RESOLVE,
  chromatic: CHROMATIC,
  mosaic: MOSAIC,
  'zoom-blur': ZOOM_BLUR,
  mirror: MIRROR,
  fisheye: FISHEYE,
  echo: ECHO,
};

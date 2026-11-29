import { z } from 'zod';

// ── fx primitive "strobe": a pulse train over the target's own pixels (a row of FX_PRIMITIVES) ──
//
// Lowered by editor/presets/fx-strobe.ts. Photosensitivity is a hard constraint, enforced by the lowering
// whatever the fields ask for: at most STROBE_MAX_RATE pulses in any second, and a pulse never moves a pixel
// further than the ceiling (a share of the way to the pulse colour).

/** The most pulses the engine fires in one second (the WCAG general-flash threshold). */
export const STROBE_MAX_RATE = 3;

export const strobe = {
  params: {
    mode: z.enum(['flash', 'flicker', 'rgb']).optional(),
    // Up to 12 may be authored so a template that asks for more is warned (sameness-lint: fx_strobe_rate);
    // the lowering clamps it to STROBE_MAX_RATE.
    rate: z.number().min(0.5).max(12).optional(),
    width: z.number().min(0.1).max(0.8).optional(),
    jitter: z.number().min(0).max(1).optional(),
  },
  // intensity × ceiling = how far a pulse moves each pixel toward its colour (0.3 at most): the luminance cap.
  defaults: { duration: 2, ease: 'linear', ceiling: 0.3, intensity: 0.8 },
};

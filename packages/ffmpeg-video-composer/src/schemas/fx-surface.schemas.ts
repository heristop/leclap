import { z } from 'zod';

// ── fx primitives "glass", "resolve", "chromatic", "mosaic", "zoom-blur", "mirror", "fisheye" and "echo": they reshape the target's own pixels (rows of FX_PRIMITIVES) ──
//
// Lowered by editor/presets/fx-glass.ts, fx-resolve.ts, fx-chromatic.ts, fx-mosaic.ts, fx-zoom-blur.ts, fx-mirror.ts, fx-fisheye.ts and fx-echo.ts, from a copy of the target region the fx kit
// hands them.

export const glass = {
  params: {
    tone: z.enum(['dark', 'light']).optional(),
    frost: z.number().min(0).max(0.3).optional(),
    saturation: z.number().min(0).max(1).optional(),
    highlight: z.number().min(0).max(1).optional(),
    ramp: z.number().min(0.1).max(1.5).optional(),
  },
  // intensity × ceiling = how far the glass is tinted toward `color` (default: a deep shade of the light colour
  // on dark glass, the light colour itself on light glass). `duration` is how long the card stays.
  defaults: { duration: 4, ease: 'linear', ceiling: 0.3, intensity: 0.5 },
};

export const resolve = {
  params: {
    blur: z.number().min(0).max(0.2).optional(),
    scale: z.number().min(1).max(1.2).optional(),
    fade: z.number().min(0.1).max(1).optional(),
  },
  // Not a light: intensity scales how far out of focus and how large it starts (the ceiling only bounds the row).
  defaults: { duration: 0.7, ease: 'cubic-bezier(0.16, 1, 0.3, 1)', ceiling: 0.35, intensity: 1 },
};

export const chromatic = {
  params: {
    shift: z.number().min(0.001).max(0.03).optional(),
    angle: z.number().min(-180).max(180).optional(),
    jitter: z.number().min(0).max(1).optional(),
  },
  // Not a light: intensity scales the split at the hit (the ceiling only bounds the row). A hit, then a fast settle.
  defaults: { duration: 0.35, ease: 'cubic-bezier(0.16, 1, 0.3, 1)', ceiling: 0.35, intensity: 1 },
};

export const mosaic = {
  params: {
    block: z.number().min(0.005).max(0.5).optional(),
    mode: z.enum(['resolve', 'pixelate', 'hold']).optional(),
    steps: z.number().int().min(2).max(12).optional(),
  },
  // Not a light: intensity scales the block size (the ceiling only bounds the row).
  defaults: { duration: 0.7, ease: 'cubic-bezier(0.16, 1, 0.3, 1)', ceiling: 0.35, intensity: 1 },
};

/** The most copies a zoom blur blends: each is a full-region exact zoom per frame (measured: docs/template-configuration.md). */
export const ZOOM_BLUR_MAX_SAMPLES = 5;

export const zoomBlur = {
  params: {
    strength: z.number().min(0.01).max(0.4).optional(),
    center: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
    samples: z.number().int().min(3).max(ZOOM_BLUR_MAX_SAMPLES).optional(),
    smear: z.number().int().min(0).max(3).optional(),
  },
  // Not a light: intensity scales the zoom (the ceiling only bounds the row). A hit, then a fast settle.
  defaults: { duration: 0.45, ease: 'cubic-bezier(0.16, 1, 0.3, 1)', ceiling: 0.35, intensity: 1, period: 0.3 },
};

export const mirror = {
  params: {
    mode: z.enum(['horizontal', 'vertical', 'quad']).optional(),
    side: z.enum(['start', 'end']).optional(),
    seam: z.number().min(0.2).max(0.8).optional(),
  },
  // Not a light: it holds for `duration` (the ceiling only bounds the row; intensity is unused).
  defaults: { duration: 2, ease: 'linear', ceiling: 0.35, intensity: 1 },
};

export const fisheye = {
  params: {
    strength: z.number().min(0.05).max(1).optional(),
    center: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
    curve: z.number().min(0).max(1).optional(),
  },
  // Not a light: it holds for `duration` (the ceiling only bounds the row). Intensity scales the strength.
  defaults: { duration: 2, ease: 'linear', ceiling: 0.35, intensity: 1 },
};

export const ECHO_MAX_FRAMES = 8;

export const echo = {
  params: {
    frames: z.number().int().min(2).max(ECHO_MAX_FRAMES).optional(),
    decay: z.number().min(0.1).max(0.95).optional(),
    mode: z.enum(['trail', 'ghost']).optional(),
  },
  // Not a light: intensity scales the weight of the older frames (the ceiling only bounds the row). A pass is a
  // short burst of trail on the moving part of the shot.
  defaults: { duration: 1, ease: 'linear', ceiling: 0.35, intensity: 1 },
};

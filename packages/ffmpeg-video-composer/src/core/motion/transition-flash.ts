// The `flash` designed transition: a cut on the beat. The outgoing scene switches to the incoming one on the
// midpoint frame, and a flash of colour (white by default; the boundary's `color`, e.g. the theme accent) is
// laid over it: one frame of build-up, the peak on the cut frame at full strength, then 1-2 frames that ease
// out. 2-4 frames in all, a hit, unlike xfade's `fadewhite`, which is a slow crossfade through white.
//
// Each flash frame is a full-frame colour source at a fixed alpha (colorchannelmixer aa) overlaid for exactly
// that frame: no per-pixel expression. Filters: color, format, colorchannelmixer, setpts, overlay: all on the
// on-device allowlist.

import { parseEasing, type EasingSpec } from './easing';
import { fmt } from './hermite';
import { cutSwitch, cutFrame, frameCount, frameGrid, frameWindow } from './transition-hit';
import { hexSource } from './transition-drip';

/** Default fall-off of the flash: the decay eases out (fast first, then a tail). */
export const FLASH_EASE = 'cubic-bezier(0.25, 0.46, 0.45, 0.94)';
export const FLASH_FALLBACK_COLOR = '#FFFFFF';
/** The build-up frame before the peak. */
const LEAD_LEVEL = 0.45;
/** Length of the whole flash, seconds; clamped to 2-4 frames. */
const FLASH_SECONDS = 0.1;

export interface FlashLevel {
  /** 0-based frame of the transition. */
  frame: number;
  /** Opacity of the colour over that frame, 0..1. */
  level: number;
}

interface FlashTiming {
  duration: number;
  fps: number;
  ease?: EasingSpec;
}

/** The flash's frames and strengths: a lead, the peak on the cut frame (1), then an eased-out decay. */
export function flashLevels(timing: FlashTiming): FlashLevel[] {
  const total = Math.min(4, Math.max(2, Math.round(timing.fps * FLASH_SECONDS)));
  const count = frameCount(timing.duration, timing.fps);
  // The hit sits on the cut frame, pulled back so its decay still lands inside the transition.
  const cut = Math.max(0, Math.min(cutFrame(timing.duration, timing.fps), count - 2));
  const lead: FlashLevel[] = total >= 3 && cut >= 1 ? [{ frame: cut - 1, level: LEAD_LEVEL }] : [];
  const decay = Math.min(total - 1 - lead.length, Math.max(0, count - 1 - cut));
  const fn = parseEasing(timing.ease ?? FLASH_EASE).fn;
  const after = Array.from({ length: decay }, (_, i): FlashLevel => {
    const level = 1 - fn((i + 1) / (decay + 1));

    return { frame: cut + 1 + i, level: Math.min(0.95, Math.max(0.05, level)) };
  });

  return [...lead, { frame: cut, level: 1 }, ...after];
}

export interface FlashSpec {
  id: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  ease?: EasingSpec;
  /** `#rgb` / `#rrggbb`, optionally `@alpha` (scales the whole flash); anything else falls back to white. */
  color?: string;
  tail: string;
  in: string;
  mix: string;
}

// The `@alpha` suffix of a colour (1 when there is none or a hex colour does not carry one).
function colorAlpha(color: string | undefined): number {
  const alpha = Number(/@(\d*\.?\d+)\s*$/.exec(color ?? '')?.[1] ?? 1);

  return Math.min(1, Math.max(0, alpha));
}

/** The flash composite: [tail] + [in] → [mix]. */
export function flashGraph(spec: FlashSpec): string {
  const { id, fps } = spec;
  const color = hexSource(spec.color) ?? `0x${FLASH_FALLBACK_COLOR.slice(1)}`;
  const strength = colorAlpha(spec.color);
  const levels = flashLevels(spec).map((l) => ({ ...l, level: l.level * strength }));
  const frames = Math.max(1, Math.round(spec.duration * fps)) + 1;
  const base = cutSwitch({ ...spec, format: fmt, out: `${id}k0` });
  const sources = levels.map((l, i) => {
    const alpha = l.level >= 1 ? '' : `,colorchannelmixer=aa=${fmt(l.level)}`;

    return `color=c=${color}:s=${spec.width}x${spec.height}:r=${fps}:d=${fmt(frames / fps)},format=rgba${alpha},${frameGrid(fps)}[${id}f${i}]`;
  });
  const overlays = levels.map((l, i) => {
    const out = i === levels.length - 1 ? spec.mix : `${id}k${i + 1}`;
    const enable = frameWindow(l.frame, l.frame + 1, fps, fmt);

    return `[${id}k${i}][${id}f${i}]overlay=0:0:enable=${enable}:eof_action=pass[${out}]`;
  });

  return [base, ...sources, ...overlays].join(';');
}

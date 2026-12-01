// Advisory findings for transitions, surfaced with the motion warnings (they never fail validation):
//   spin_aspect_fallback  a `spin` / `spin-ccw` in a frame so wide or tall that covering the corners of the turn
//                         would zoom past what FFmpeg scales: the boundary crossfades instead of turning.

import { spinCrossfades } from '@/core/motion/transition-spin';
import { effectiveOrientation } from '@/core/platforms';
import { resolutionScale } from '@/core/resolution';

type Bag = Record<string, unknown>;

// Structurally a MotionWarning (motion-lint.ts, which imports this module for its lint).
interface MotionWarning {
  path: string;
  code: string;
  message: string;
  severity: 'warn';
  hint: string;
}

const SPINS = new Set(['spin', 'spin-ccw']);

function typeOf(transition: unknown): string | undefined {
  return transition !== null && typeof transition === 'object' ? ((transition as Bag).type as string) : undefined;
}

/** `spin_aspect_fallback` for every spin boundary whose frame makes it crossfade; `expanded`: partials expanded. */
export function transitionAdvisories(expanded: unknown): MotionWarning[] {
  const data = expanded as Bag | null | undefined;
  const sections = Array.isArray(data?.sections) ? (data.sections as Bag[]) : [];
  const global = (data?.global ?? {}) as Bag & { orientation?: string; platform?: string; aspect?: string };
  const [width, height] = resolutionScale(
    effectiveOrientation(global),
    typeof global.resolution === 'string' ? global.resolution : undefined
  )
    .split(':')
    .map(Number);

  if (!spinCrossfades(width, height)) return [];

  // The last section has no boundary after it.
  const found = sections.slice(0, -1).flatMap((section, index) => {
    // Like the renderer: a section's own transition wins whole, a typeless one included.
    const own = section.transition ?? undefined;
    const type = typeOf(own ?? global.transition);

    if (type === undefined || !SPINS.has(type)) return [];

    return [
      {
        path: own === undefined ? 'global.transition' : `sections[${index}].transition`,
        code: 'spin_aspect_fallback',
        severity: 'warn',
        message: `"${type}" crossfades in a ${width}x${height} frame: covering the corners of a turn would need an image wider than FFmpeg scales.`,
        hint: 'Pick another transition (fade, wipe, iris) for this ratio, or render a less extreme aspect or a lower resolution.',
      } satisfies MotionWarning,
    ];
  });

  // A global default is one finding, however many boundaries inherit it.
  return found.filter((warning, index) => found.findIndex((other) => other.path === warning.path) === index);
}

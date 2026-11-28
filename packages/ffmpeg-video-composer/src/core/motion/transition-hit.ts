// What the glitch, rgb-split and flash transitions share: they are beat cuts, so the switch from the outgoing
// to the incoming scene happens on ONE frame (the midpoint of the transition) and a hit is laid over it. Both
// scenes play for the whole transition (the tail and the head of the neighbours), so a hit that straddles the
// cut shows motion on either side of it.

/**
 * Restamps a branch on the frame grid: after the trims, frames can sit 1 µs off a generated source's. Rounded
 * to the nearest tick, like the demuxers: a truncated stamp (266666 for 266666.67) sits a tick before the
 * native frames the next boundary trims against, and a trim at 0.4 s then takes one frame too many.
 */
export function frameGrid(fps: number): string {
  return `setpts=round(N/(${fps}*TB))`;
}

/** The frame of the transition (0-based) the incoming scene starts on. */
export function cutFrame(duration: number, fps: number): number {
  return Math.round((duration / 2) * fps);
}

/** Frames in the transition. */
export function frameCount(duration: number, fps: number): number {
  return Math.max(1, Math.round(duration * fps));
}

// A bound half a frame before a frame's instant: the frame itself is always inside, whatever the rounding.
export function earlyBound(frame: number, fps: number): number {
  return Math.max(0, (frame - 0.5) / fps);
}

/** `enable` expression for frames [from, to): `to` undefined = from then on. */
export function frameWindow(from: number, to: number | undefined, fps: number, format: (n: number) => string): string {
  const start = `gte(t,${format(earlyBound(from, fps))})`;

  return to === undefined ? `'${start}'` : `'${start}*lt(t,${format(earlyBound(to, fps))})'`;
}

interface Switch {
  tail: string;
  in: string;
  id: string;
  duration: number;
  fps: number;
  out: string;
  format: (n: number) => string;
}

/** The hard switch: the outgoing scene until the cut frame, the incoming one from it on. */
export function cutSwitch(s: Switch): string {
  const grid = frameGrid(s.fps);
  const enable = frameWindow(cutFrame(s.duration, s.fps), undefined, s.fps, s.format);

  return (
    `[${s.tail}]${grid}[${s.id}tg];[${s.in}]${grid}[${s.id}ig];` +
    `[${s.id}tg][${s.id}ig]overlay=0:0:enable=${enable}[${s.out}]`
  );
}

/** A #RRGGBB colour as `color` takes it, or undefined. */
export function sourceColor(color: string | undefined): string | undefined {
  const hex = /^#?([0-9a-f]{6})(?:@.*)?$/i.exec(color?.trim() ?? '')?.[1];

  return hex ? `0x${hex.toUpperCase()}` : undefined;
}

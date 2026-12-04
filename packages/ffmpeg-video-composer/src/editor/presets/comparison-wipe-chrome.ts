// What rides the edge of a comparison wipe: the shadow the after casts on the before, the divider on the edge and
// the handle centred on it. Each is a small generated image (a sprite, a traced path) or a `color` source, faded
// in and out with `fade` (alpha only) and overlaid at the eased edge, inside the half-open window of the sweep.
// Device filters only: fps, format, fade, overlay and color; the images come from the asset stage.

import type { Filter, FilterGraphChain } from '../../core/types';
import type { Rect } from '../../core/layout/comparison-geometry';
import { WIPE_KEYLINE, knobSweep, wipeFades, type WipeLook } from '../../core/layout/comparison-wipe-options';
import { fmt } from '../../core/motion/hermite';
import { rasterSource } from './fx-sprites';
import { windowExpr } from './graphics-spec';
import { traceUrl } from './path-raster';
import { encodeCommands } from './path-svg';
import type { LayoutEnv } from './layout-env';

export interface Sweep {
  at: number;
  duration: number;
}

export interface Edge {
  /** The eased edge, in px along the sweep axis. */
  expr: string;
  look: WipeLook;
  rect: Rect;
  sweep: Sweep;
}

type ChromeEnv = Pick<LayoutEnv, 'fps' | 'color' | 'input'>;

/** The half-open window of the sweep: at its end (the poster time of a short hold) nothing of it is left. */
export function sweepWindow(sweep: Sweep): string {
  return `enable=${windowExpr(sweep.at, sweep.at + sweep.duration)}`;
}

/** The alpha ramps in at the sweep start and out to its end. */
export function fadeFilters(sweep: Sweep, fps: number): Filter[] {
  const fades = wipeFades(sweep, fps);
  const end = sweep.at + sweep.duration;

  return [
    { type: 'fade', value: `t=in:st=${fmt(sweep.at)}:d=${fmt(fades.in)}:alpha=1` },
    { type: 'fade', value: `t=out:st=${fmt(end - fades.out)}:d=${fmt(fades.out)}:alpha=1` },
  ];
}

// The overlay that puts a layer of `size` px across the edge, centred on it and on the pane across the sweep. A
// knob sits a third of the way across instead (clear of the callouts at the foot of the pane and of the middle,
// where the change usually is), and its centre stops short of the ends so it is never cut by the pane.
function rideOverlay(edge: Edge, size: { w: number; h: number }, knob = false): string {
  const { look, rect } = edge;
  const [along, across] = look.horizontal ? [size.w, size.h] : [size.h, size.w];
  const [span, room] = look.horizontal ? [rect.w, rect.h] : [rect.h, rect.w];
  const centre = knob ? `clip(${edge.expr},${along / 2},${span - along / 2})` : edge.expr;
  const offset = knob ? Math.round(room / 3 - across / 2) : (room - across) / 2;
  const position = look.horizontal
    ? `x='${centre}-${along / 2}':y=${offset}`
    : `x=${offset}:y='${centre}-${along / 2}'`;

  return `${position}:${sweepWindow(edge.sweep)}`;
}

// A colour token as the 6-hex RGB a generated image takes; white when it is not a plain hex colour.
function hex(color: string, env: ChromeEnv): string {
  const match = /^(?:0x|#)([0-9a-f]{6})(?:@.*)?$/i.exec(env.color(color));

  return (match?.[1] ?? 'ffffff').toLowerCase();
}

// A strip `thickness` px thick along the edge, of a colour (with its alpha), laid on `io[0]` centred on the edge.
function stripChains(
  edge: Edge,
  env: ChromeEnv & { total: number; fade: boolean },
  strip: { color: string; thickness: number; label: string },
  io: string[]
): FilterGraphChain[] {
  const { rect } = edge;
  const [w, h] = edge.look.horizontal ? [strip.thickness, rect.h] : [rect.w, strip.thickness];
  const half = Math.floor(strip.thickness / 2);
  const position = edge.look.horizontal ? `x='${edge.expr}-${half}':y=0` : `x=0:y='${edge.expr}-${half}'`;

  return [
    {
      filters: [
        { type: 'color', value: `c=${strip.color}:s=${w}x${h}:r=${env.fps}:d=${fmt(env.total)}` },
        { type: 'format', value: 'rgba' },
        ...(env.fade ? fadeFilters(edge.sweep, env.fps) : []),
      ],
      outputs: [strip.label],
    },
    {
      inputs: [io[0], strip.label],
      filters: [{ type: 'overlay', value: `${position}:${sweepWindow(edge.sweep)}` }],
      outputs: [io[1]],
    },
  ];
}

/**
 * The divider on the edge: `width` px of its colour at 0.9 alpha over a dark keyline on either side, faded in and
 * out unless `fade` is off.
 */
export function dividerChains(edge: Edge, env: ChromeEnv & { total: number; fade: boolean }, io: string[]) {
  const divider = edge.look.divider;

  if (!divider) return [];

  const color = env.color(divider.color);
  const keyline = `${env.color(WIPE_KEYLINE.color)}@${WIPE_KEYLINE.alpha}`;
  const thickness = divider.width + 2 * divider.keyline;

  return [
    ...stripChains(edge, env, { color: keyline, thickness, label: 'cmp_wk' }, [io[0], 'cmp_wkv']),
    ...stripChains(
      edge,
      env,
      { color: color.includes('@') ? color : `${color}@0.9`, thickness: divider.width, label: 'cmp_wd' },
      ['cmp_wkv', io[1]]
    ),
  ];
}

/**
 * The shadow: a band of black, `peak` alpha on the edge falling off as a gaussian over `reach` px on either side,
 * laid on the before before the after covers the half on its own side. A thin sprite, stretched along the edge.
 * Null when the segment takes no extra input.
 */
export function shadowChains(edge: Edge, env: ChromeEnv, io: string[]): FilterGraphChain[] | null {
  const shadow = edge.look.shadow;

  if (!shadow) return [];

  const { rect, look } = edge;
  const across = 2 * shadow.reach;
  const [w, h] = look.horizontal ? [across, 2] : [2, across];
  const size = look.horizontal ? { w: across, h: rect.h } : { w: rect.w, h: across };
  const source = rasterSource({
    kind: 'band',
    w,
    h,
    tilt: look.horizontal ? 0 : 90,
    profile: 'soft',
    width: shadow.reach,
    peak: shadow.peak,
    color: '000000',
  });
  const band = env.input('cmp_wipe_shadow', { ...source, scaleTo: `${size.w}:${size.h}` });

  if (!band) return null;

  return [
    {
      inputs: [band],
      filters: [{ type: 'fps', value: String(env.fps) }, ...fadeFilters(edge.sweep, env.fps)],
      outputs: ['cmp_wsh'],
    },
    { inputs: [io[0], 'cmp_wsh'], filters: [{ type: 'overlay', value: rideOverlay(edge, size) }], outputs: [io[1]] },
  ];
}

// Two chevrons pointing away from the centre of a `box` px square along the sweep axis (‹ › or ˄ ˅): each is a
// move to one arm's end, a line to its tip, a line to the other arm's end.
function chevrons(box: number, diameter: number, horizontal: boolean): string {
  const c = box / 2;
  const tip = Number((diameter * 0.3).toFixed(2));
  const arm = Number((diameter * 0.12).toFixed(2));

  function point(along: number, across: number): number[] {
    return horizontal ? [c + along, c + across] : [c + across, c + along];
  }

  function chevron(sign: number): Array<Array<string | number>> {
    return [
      ['M', ...point(sign * (tip - arm), -arm)],
      ['L', ...point(sign * tip, 0)],
      ['L', ...point(sign * (tip - arm), arm)],
    ];
  }

  return encodeCommands([...chevron(-1), ...chevron(1)] as never);
}

/**
 * The handle: a knob of the divider's colour with a soft dark halo, and two dark chevrons pointing along the
 * sweep, composed once at its size then faded and ridden along the edge. Null when the segment takes no extra input.
 */
export function handleChains(edge: Edge, env: ChromeEnv, io: string[]): FilterGraphChain[] | null {
  const handle = edge.look.handle;

  if (!handle) return [];

  const { diameter, halo } = handle;
  const box = diameter + 2 * halo;
  const span = edge.look.horizontal ? edge.rect.w : edge.rect.h;
  const knob = env.input(
    'cmp_wipe_handle_knob',
    rasterSource({ kind: 'piece', shape: 'disc', w: diameter, h: diameter, color: hex(handle.color, env) })
  );
  const glow = env.input(
    'cmp_wipe_handle_halo',
    rasterSource({
      kind: 'glow',
      w: box,
      h: box,
      inset: halo,
      radius: diameter / 2,
      sigma: halo / 2,
      peak: 0.3,
      color: '000000',
    })
  );
  const path = chevrons(box, diameter, edge.look.horizontal);
  const marks = env.input('cmp_wipe_handle_chevrons', {
    url: traceUrl({
      mode: 'cover',
      x: 0,
      y: 0,
      w: box,
      h: box,
      thickness: handle.stroke,
      caps: 'round',
      color: hex(handle.chevrons, env),
      path,
    }),
    still: true,
    hold: true,
  });

  if (!knob || !glow || !marks) return null;

  return [
    { inputs: [glow, knob], filters: [{ type: 'overlay', value: `${halo}:${halo}:format=rgb` }], outputs: ['cmp_whk'] },
    {
      inputs: ['cmp_whk', marks],
      filters: [
        { type: 'overlay', value: '0:0:format=rgb' },
        { type: 'fps', value: String(env.fps) },
        ...fadeFilters(knobSweep(edge.sweep, edge.look.curve, span, box / 2), env.fps),
      ],
      outputs: ['cmp_wh'],
    },
    {
      inputs: [io[0], 'cmp_wh'],
      filters: [{ type: 'overlay', value: rideOverlay(edge, { w: box, h: box }, true) }],
      outputs: [io[1]],
    },
  ];
}

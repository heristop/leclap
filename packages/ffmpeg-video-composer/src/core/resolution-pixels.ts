// Authored pixels at a bigger frame. Every pixel a template author writes (a 40 px title, a 6 px rule, an
// overlay 900 px wide) is written for the frame the template was authored at: 720 on the short side (1080 for
// square). `global.resolution` renders a larger frame, so those pixels grow by the same factor and the layout
// stays the same, only sharper. Presets that derive their sizes from the frame (captions, title cards, fx
// primitives) already follow the frame and are left alone; this scales only what the author typed.
//
// Fractions (`0.5`, `"iw*0.25"`), times, counts, colours and unknown expressions are never touched.
//
// A frame that is not one of the three base frames (feed, classic, cinema, tall, a custom ratio) also moves the
// absolute positions the author typed as plain numbers (`x: 640`, `position: "100:200"`, an x/y keyframe): each
// axis maps by the frame over the authored base frame, so a centred title stays centred and a bottom caption
// stays at the bottom. Sizes still follow the short side only, and expressions (`w-150`, `(w-text_w)/2`) are
// left to the frame they already read.

import { DEFAULT_FOCUS_THICKNESS, resolveFocusLook } from '../schemas/focus-looks';
import { LOWER_THIRD_STYLE_REVEALS, type LowerThirdStyle } from '../schemas/text.schemas';
import {
  X_KEYS,
  Y_KEYS,
  delta,
  scaleNumber,
  scalePathData,
  withOffset,
  type PixelOffset,
} from './resolution-pixel-math';
import { scaleExpression, scaleTimeline } from './resolution-expressions';

export type { PixelOffset };

type Json = unknown;
type Obj = Record<string, Json>;

function plainNumber(value: Json): number | undefined {
  if (typeof value === 'number') return value;

  return typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : undefined;
}

function readsTime(value: Json): value is string {
  return typeof value === 'string' && /(?<![\w.])t(?![\w])/.test(value);
}

// An absolute coordinate: its value times the factor, plus the centring offset. Expressions and relative
// offsets ("+20") read the frame or the position they are added to, so they only scale.
function scalePosition(value: Json, key: string, factor: number, zeroIsPixel: boolean): Json {
  if (readsTime(value)) return scaleTimeline(value, factor, delta(key), zeroIsPixel) ?? value;

  const scaled = scaleValue(value, factor);
  const shift = delta(key);
  const plain = plainNumber(value);

  if (shift === 0 || plain === undefined || (plain === 0 && !zeroIsPixel) || !isPixels(plain, false)) return scaled;

  const moved = plain * factor + shift;
  const result = Number.isInteger(plain) ? Math.round(moved) : Math.round(moved * 100) / 100;

  return typeof value === 'number' ? result : String(result);
}

function isObj(value: Json): value is Obj {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// A fraction in (-1,1) reads as a share of the frame, never as pixels. On a size, -1 and -2 are FFmpeg's keep-aspect.
function isPixels(value: number, keepAspect: boolean): boolean {
  if (keepAspect && (value === -1 || value === -2)) return false;

  return value === 0 || Math.abs(value) >= 1;
}

function scaleValue(value: Json, factor: number, keepAspect = false): Json {
  if (typeof value === 'number') return isPixels(value, keepAspect) ? scaleNumber(value, factor) : value;

  return typeof value === 'string' ? scaleString(value, factor, keepAspect) : value;
}

function scaleString(value: string, factor: number, keepAspect: boolean): Json {
  const trimmed = value.trim();

  if (keepAspect && (trimmed === '-1' || trimmed === '-2')) return value;

  if (/^\d+(\.\d+)?$/.test(trimmed)) return scaleValue(Number(trimmed), factor, keepAspect);

  if (/^[+-]\d+(\.\d+)?$/.test(trimmed)) return `${trimmed[0]}${scaleNumber(Number(trimmed.slice(1)), factor)}`;

  // 2*40, (1280/2): no frame names at all, so the whole value is a size.
  if (/^[\d\s.+\-*/()]+$/.test(trimmed)) return `(${trimmed})*${factor}`;

  return scaleExpression(value, factor);
}

// "x:y" / "w:h" pairs ("100:200", "640:-1", "iw:ih-80").
function scalePair(value: Json, factor: number, keepAspect: boolean, position = false): Json {
  if (typeof value !== 'string') return value;

  return value
    .split(':')
    .map((part, index) =>
      String(
        position ? scalePosition(part, index === 0 ? 'x' : 'y', factor, true) : scaleValue(part, factor, keepAspect)
      )
    )
    .join(':');
}

// Keys that are a size: FFmpeg reads a negative one as keep-aspect.
const SIZE_KEYS = new Set(['w', 'h', 'width', 'height']);

// A box that also has a pixel size reads its zero x/y as pixels (a full-frame mask { x: 0, w: 1280 }); a bare
// 0 may be a fraction of a target.
function hasPixelSize(node: Obj): boolean {
  return [...SIZE_KEYS].some((key) => typeof node[key] === 'number' && Math.abs(node[key]) >= 2);
}

function scaleKeys(node: Obj, keys: readonly string[], factor: number, pair = false, positions = true): Obj {
  const out: Obj = { ...node };
  const zeroIsPixel = hasPixelSize(node);

  for (const key of keys) {
    if (!(key in out)) continue;

    if (pair) {
      out[key] = scalePair(out[key], factor, key === 'scale', key === 'position');
      continue;
    }

    out[key] =
      positions && (X_KEYS.has(key) || Y_KEYS.has(key))
        ? scalePosition(out[key], key, factor, zeroIsPixel)
        : scaleValue(out[key], factor, SIZE_KEYS.has(key));
  }

  return out;
}

// Filters whose `values` are frame geometry. drawbox's `t` may be the word "fill".
const FILTER_KEYS: Record<string, readonly string[]> = {
  drawtext: ['x', 'y', 'fontsize', 'borderw', 'shadowx', 'shadowy', 'boxborderw', 'line_spacing'],
  drawbox: ['x', 'y', 'w', 'h', 't'],
  scale: ['w', 'h'],
  crop: ['x', 'y', 'w', 'h'],
  pad: ['x', 'y', 'w', 'h'],
};

// Graphics keys that are pixels, by primitive; `fx` carries its own frame-relative scaling.
const GRAPHIC_KEYS: Record<string, readonly string[]> = {
  '*': ['x', 'y', 'width', 'height', 'thickness', 'inset', 'length', 'clearance', 'radius'],
  focus: ['amount'],
  ticker: ['speed', 'size'],
  fx: [],
};

// A mask's shape, on an overlay input or on a section's own clip.
const MASK_SHAPE = /^sections\.(inputs\.)?options\.mask\.shape$/;

const PATH_KEYS: Array<[RegExp, readonly string[]]> = [
  [/(^|\.)(reveal|exit)$/, ['distance']],
  [/^sections\.kinetic$/, ['size', 'x', 'y', 'maxWidth', 'amplitude', 'distance']],
  [/^sections\.kinetic\.fill\.sweep$/, ['width']],
  [/^sections\.camera\.shake$/, ['amplitude']],
  [/(^|\.)transition\.through$/, ['size', 'x', 'y']],
  [/(^|\.)effect\.shadow$/, ['dx', 'dy']],
  [/(^|\.)effect\.outline$/, ['width']],
  [/^global\.theme$/, ['radius']],
  [/(^|\.)mask$/, ['feather']],
  [/^sections\.(titleCard\.(kicker|headline|subtitle)Style|caption)$/, ['fontsize']],
  [/^sections\.caption\.fit$/, ['minSize']],
  [/^sections\.layout\.divider$/, ['width']],
  [/^sections\.options\.layers$/, ['x', 'y', 'w', 'h']],
  [/^sections\.inputs\.options\.motion$/, ['distance']],
  [/(^|\.)(target|clip)$/, ['x', 'y', 'w', 'h', 'radius']],
  [MASK_SHAPE, ['x', 'y', 'w', 'h', 'radius', 'cx', 'cy', 'rx', 'ry']],
  [/^global\.overlays$/, ['size']],
  [/^global\.watermark$/, ['margin']],
  [/^sections\.subtitles\.style$/, ['size']],
];
const PAIR_KEYS: Array<[RegExp, readonly string[]]> = [
  [/^(sections\.inputs\.options|global\.animations)$/, ['position', 'scale']],
];
const TRACK_PATH = /^sections\.((inputs\.options|graphics|filters)\.animate|camera)$/;

function scaleFilters(filters: Json[], factor: number): Json[] {
  return filters.map((filter) => {
    if (!isObj(filter) || !isObj(filter.values)) return filter;

    const keys = typeof filter.type === 'string' ? FILTER_KEYS[filter.type] : undefined;

    return keys ? { ...filter, values: scaleKeys(filter.values, keys, factor) } : filter;
  });
}

function scaleTracks(animate: Obj, factor: number): Obj {
  const out = { ...animate };

  for (const axis of ['x', 'y']) {
    const track = out[axis];

    if (Array.isArray(track)) {
      out[axis] = track.map((key: Json) => (isObj(key) && 'v' in key ? { ...key, v: scaleValue(key.v, factor) } : key));
    }
  }

  return out;
}

const SHAPE_KEYS = ['cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'amplitude', 'wavelength'];

function scalePoints(points: Json[], factor: number): Json[] {
  return points.map((point: Json) =>
    Array.isArray(point)
      ? point.map((n: Json, i: number) => scalePosition(n, i === 0 ? 'x' : 'y', factor, true))
      : point
  );
}

// A `path` graphic draws in output px unless it has a `target` (then its coordinates are fractions of it).
function scalePathGraphic(graphic: Obj, factor: number): Obj {
  if (graphic.target !== undefined) return graphic;

  const out: Obj = { ...graphic };
  const { points, shape, d, dash, head } = graphic;

  if (Array.isArray(points)) out.points = scalePoints(points, factor);

  if (isObj(shape)) out.shape = scaleKeys(shape, SHAPE_KEYS, factor);

  if (typeof d === 'string') out.d = scalePathData(d, factor);

  if (Array.isArray(dash)) out.dash = dash.map((n: Json) => scaleValue(n, factor));

  if (isObj(head)) out.head = scaleKeys(head, ['size'], factor);

  return out;
}

// A `shape` graphic: x/y/width/height are fractions of its `target`; `d` is px unless a viewBox fits it.
function scaleShapeGraphic(graphic: Obj, factor: number): Obj {
  const targeted = graphic.target !== undefined;
  const box = targeted ? [] : ['x', 'y', 'width', 'height'];
  const out = scaleKeys(graphic, [...box, 'thickness', 'radius'], factor);

  if (isObj(out.stroke)) out.stroke = scaleKeys(out.stroke, ['width'], factor);

  if (typeof out.d === 'string' && !targeted && out.viewBox === undefined) out.d = scalePathData(out.d, factor);

  return out;
}

function scaleGraphic(graphic: Obj, factor: number): Obj {
  const type = typeof graphic.type === 'string' ? graphic.type : '*';

  if (type === 'shape') return scaleShapeGraphic(graphic, factor);

  const scaled = scaleKeys(
    graphic,
    GRAPHIC_KEYS[type] ?? GRAPHIC_KEYS['*'],
    factor,
    false,
    graphic.target === undefined
  );

  return type === 'path' ? scalePathGraphic(scaled, factor) : scaled;
}

// An html layer lays out its own CSS (px) in its authored box, so the box stays; the drawn layer is scaled up
// to the grown box by `options.scale` (an author's own scale is a pair of px and scales with the rest).
function htmlLayerBox(input: Obj): Obj {
  const { width, height, options } = input;

  if (typeof width !== 'number' || typeof height !== 'number') return input;

  const authored = isObj(options) ? options : {};

  if (authored.scale !== undefined) return input;

  // The authored box as a pair: the pass over `options` grows it with every other pair of px.
  return { ...input, options: { ...authored, scale: `${width}:${height}` } };
}

// Entrances and exits that travel without saying how far use the engine's 60 px: name it, in authored px, so
// the pass over `distance` grows it with the rest. `reveal: "rise"` becomes `{ type: "rise", distance: 60 }`.
const TRAVELS = new Set(['rise', 'slide-left', 'slide-right']);
const DEFAULT_TRAVEL = 60;

function withTravel(value: Json): Json {
  if (typeof value === 'string') return TRAVELS.has(value) ? { type: value, distance: DEFAULT_TRAVEL } : value;

  if (!isObj(value) || typeof value.type !== 'string') return value;

  return TRAVELS.has(value.type) && value.distance === undefined ? { ...value, distance: DEFAULT_TRAVEL } : value;
}

// The engine's own defaults that are px, written out where the descriptor can carry them, so the pass over the
// keys grows them: the title card and lower third entrance (rise), the 2 px text shadow and outline, the
// 6 px camera shake. Only runs above factor 1, so a render at the default size never sees them.
function defaultReveal(node: Obj, path: string): Obj {
  if (node.reveal !== undefined) return node;

  if (path === 'sections.titleCard') return { ...node, reveal: 'rise' };

  if (path !== 'sections.lowerThird') return node;

  // An unstyled lower third rises; a styled one takes its style's entrance.
  return {
    ...node,
    reveal: node.style === undefined ? 'rise' : LOWER_THIRD_STYLE_REVEALS[node.style as LowerThirdStyle],
  };
}

function defaultEffect(node: Obj, path: string): Obj {
  if (!/(^|\.)effect$/.test(path) || path === 'sections.effect') return node;

  return {
    ...node,
    ...(node.shadow === true && { shadow: { dx: 2, dy: 2 } }),
    ...(node.outline === true && { outline: { width: 2 } }),
  };
}

function defaultShake(node: Obj, path: string): Obj {
  if (path !== 'sections.camera') return node;

  if (isObj(node.shake) && node.shake.amplitude !== undefined) return node;

  if (isObj(node.shake)) return { ...node, shake: { ...node.shake, amplitude: 6 } };

  return node.preset === 'handheld' && node.shake === undefined ? { ...node, shake: { amplitude: 6 } } : node;
}

function namedDefaults(node: Obj, path: string): Obj {
  return defaultShake(defaultEffect(defaultReveal(node, path), path), path);
}

function namedTravel(node: Obj, path: string): Obj {
  // A kinetic block's `exit` names a preset (`exit: "rise"`), not a text reveal.
  if (path === 'sections.kinetic') return node;

  const keys = path === 'sections.inputs.options' ? ['motion'] : ['reveal', 'exit'];
  const out: Obj = { ...node };

  for (const key of keys) {
    if (key in out) out[key] = withTravel(out[key]);
  }

  return out;
}

// A focus mark's px, its engine defaults written out: the highlight's stroke, and the values a look past classic
// gives (classic has none). The steps' regions are capture pixels, so they stay.
function scaleWalkthroughFocus(focus: Obj, factor: number): Obj {
  const out = scaleKeys(focus, ['thickness', 'padding'], factor);

  if (focus.style === 'highlight') {
    return { ...out, thickness: scaleValue(focus.thickness ?? DEFAULT_FOCUS_THICKNESS, factor) };
  }

  if (focus.style !== 'spotlight' || (focus.look ?? 'classic') === 'classic') return out;

  const { radius, feather, ring } = resolveFocusLook(focus);

  return {
    ...out,
    ...scaleKeys({ radius, feather }, ['radius', 'feather'], factor),
    ring: scaleKeys({ ...ring }, ['width'], factor),
  };
}

// The walkthrough pane is authored in the px of the texts around it, so its margins move as positions do: they
// grow, and take the centring offset. A side left at 0 stays on the frame's edge, unless `pane` fixes the size:
// the pane then starts at an absolute (padding, top), 0 by default.
function scaleWalkthroughGeometry(geometry: Obj, factor: number): Obj {
  const { padding, top, bottom, pane, radius } = geometry;

  if (Array.isArray(pane)) {
    return {
      ...geometry,
      padding: scalePosition(padding ?? 0, 'x', factor, true),
      top: scalePosition(top ?? 0, 'y', factor, true),
      pane: pane.map((side: Json) => scaleValue(side, factor)),
      ...scaleKeys({ radius }, ['radius'], factor),
    };
  }

  return {
    ...geometry,
    padding: scalePosition(padding, 'x', factor, false),
    top: scalePosition(top, 'y', factor, false),
    bottom: scalePosition(bottom, 'y', factor, false),
    ...scaleKeys({ radius }, ['radius'], factor),
  };
}

// The other layouts size themselves from the frame (core/layout/comparison-geometry.ts).
function scaleWalkthrough(layout: Obj, factor: number): Obj {
  if (layout.type !== 'walkthrough') return layout;

  return {
    ...layout,
    ...(isObj(layout.geometry) && { geometry: scaleWalkthroughGeometry(layout.geometry, factor) }),
    ...(isObj(layout.focus) && { focus: scaleWalkthroughFocus(layout.focus, factor) }),
  };
}

// The keys of `node` that are px at `path`, by the tables above.
function scaleTables(node: Obj, path: string, factor: number): Obj {
  let out = node;

  for (const [pattern, keys] of PATH_KEYS) {
    if (pattern.test(path)) out = scaleKeys(out, keys, factor);
  }

  for (const [pattern, keys] of PAIR_KEYS) {
    if (pattern.test(path)) out = scaleKeys(out, keys, factor, true);
  }

  return out;
}

function scaleInput(input: Obj, factor: number): Obj {
  return input.type === 'html' ? htmlLayerBox(input) : scaleKeys(input, ['width', 'height'], factor);
}

function scaleAt(node: Obj, path: string, factor: number): Obj {
  const out = scaleTables(namedTravel(namedDefaults(node, path), path), path, factor);

  if (path === 'sections.graphics') return scaleGraphic(out, factor);

  if (path === 'sections.inputs') return scaleInput(out, factor);

  if (path === 'sections.layout') return scaleWalkthrough(out, factor);

  // A mask drawn as a path is in frame px unless a viewBox fits it to the box.
  if (MASK_SHAPE.test(path) && typeof out.d === 'string' && out.viewBox === undefined) {
    return { ...out, d: scalePathData(out.d, factor) };
  }

  return TRACK_PATH.test(path) ? scaleTracks(out, factor) : out;
}

function walk(node: Json, path: string, factor: number): Json {
  if (Array.isArray(node)) return node.map((child: Json) => walk(child, path, factor));

  if (!isObj(node)) return node;

  const scaled = scaleAt(node, path, factor);
  const out: Obj = {};

  for (const [key, child] of Object.entries(scaled)) {
    const value = key === 'filters' && Array.isArray(child) ? scaleFilters(child, factor) : child;

    out[key] = walk(value, path ? `${path}.${key}` : key, factor);
  }

  return out;
}

/**
 * The descriptor with every authored pixel multiplied by `factor` (the same object at 1), and every absolute
 * x/y position moved by `shift` (the centring offset of an authored frame fitted inside another one). Pure.
 */
export function scaleAuthoredPixels<T>(descriptor: T, factor: number, shift?: PixelOffset): T {
  if (factor === 1 && (shift === undefined || (shift.x === 0 && shift.y === 0))) return descriptor;

  return withOffset(shift, () => walk(descriptor, '', factor) as T);
}

/**
 * A subtree of the descriptor (at `path`, in the walk's own path scheme: array indices add nothing) with its
 * pixels moved by `factor` and `shift`. Used to rebase the values a format branch wrote for another frame.
 */
export function reframePixels<T>(node: T, path: string, factor: number, shift: PixelOffset): T {
  if (factor === 1 && shift.x === 0 && shift.y === 0) return node;

  return withOffset(shift, () => walk(node, path, factor) as T);
}

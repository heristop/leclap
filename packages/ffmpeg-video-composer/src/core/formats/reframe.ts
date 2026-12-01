// Values that a format branch wrote for another frame. A landscape template rendered as `feed` takes some
// values from its `portrait` branch (the nearest base format) or its own `feed` branch, and those coordinates
// were written for that frame, not for the landscape frame the rest of the descriptor is written in. The
// build maps the whole descriptor from its authored frame once, at the end (core/resolution-pixels.ts), so
// here each such value is rebased: moved to where that final map sends it to the spot it would have had in
// its own frame. resolveFormat resolves the descriptor three ways (full, exact, default) and this tells the
// three apart: equal to `default` is the authored frame's; equal to `exact` is the format's own; else it came
// through the fallback. A branch is in its own frame even when it restates the default's number: the full and
// exact trees arrive with the numbers (and position strings) a branch wrote tagged (marker.ts tagLeaves), so a
// restated 640 differs from the default's 640 and is rebased; the tags are stripped as values move.

import { frameMap } from '../resolution';
import { reframePixels } from '../resolution-pixels';
import { untagLeaves } from './marker';

type Loose = Record<string, unknown>;

export interface FrameContext {
  /** The orientation the build renders (a format name or "W:H"). */
  frame: string;
  resolution: string | undefined;
  /** The orientation the descriptor's own pixels are written for. */
  authored: string | undefined;
  /** The frame of a value from the format's own branch. */
  own: string;
  /** The frame of a value from the nearest base format's branch. */
  fallback: string;
}

function isObject(value: unknown): value is Loose {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// The value, written for `from`, as the authored frame would write it so that the build's final map puts it
// where `from` would have: x_authored = (x_from_frame - dx_authored) / s_authored.
function rebased<T>(node: T, path: string, from: string, ctx: FrameContext): T {
  const target = frameMap(ctx.frame, ctx.resolution, ctx.authored);
  const source = frameMap(ctx.frame, ctx.resolution, from);

  return reframePixels(untagLeaves(node), path, source.factor / target.factor, {
    x: (source.dx - target.dx) / target.factor,
    y: (source.dy - target.dy) / target.factor,
  });
}

function fromOf(full: unknown, exact: unknown, ctx: FrameContext): string {
  return equal(full, exact) ? ctx.own : ctx.fallback;
}

interface Place {
  /** The path of the node in the walk's own scheme (array indices add nothing). */
  path: string;
  /** The path of the object that holds it, and its key there. */
  parent: string;
  key: string;
}

// A value moved by what its parent says it is: inside a one-key object at the parent's path.
function movedUnder(value: unknown, place: Place, from: string, ctx: FrameContext): unknown {
  return rebased<Loose>({ [place.key]: value }, place.parent, from, ctx)[place.key];
}

function childPlace(place: Place, key: string): Place {
  return { path: place.path ? `${place.path}.${key}` : key, parent: place.path, key };
}

// A filter's values mean what its type says (an x on a drawtext, a w on a scale): each moves inside a filter of
// its own type. A filter that replaced another shape moves whole.
function rebaseFilter(filter: unknown, exact: unknown, dflt: unknown, place: Place, ctx: FrameContext): unknown {
  if (equal(filter, dflt)) return filter;

  function moved(unit: unknown, from: string): unknown {
    return (movedUnder([unit], place, from, ctx) as unknown[])[0];
  }

  if (!isObject(filter) || !isObject(filter.values) || !isObject(dflt) || !isObject(dflt.values)) {
    return moved(filter, fromOf(filter, exact, ctx));
  }

  const own = isObject(exact) && isObject(exact.values) ? exact.values : {};
  const values = Object.fromEntries(
    Object.entries(filter.values).map(([key, value]) => {
      if (equal(value, (dflt.values as Loose)[key])) return [key, value];

      const unit = { type: filter.type, values: { [key]: value } };

      return [key, ((moved(unit, fromOf(value, own[key], ctx)) as Loose).values as Loose)[key]];
    })
  );

  return { ...filter, values };
}

function rebaseFilters(full: unknown[], exact: unknown[], dflt: unknown[], place: Place, ctx: FrameContext): unknown[] {
  return full.map((filter, index) => rebaseFilter(filter, exact[index], dflt[index], place, ctx));
}

// A list moves item by item (filters as units); undefined when it is not the same list in every resolution.
function rebaseList(
  full: unknown[],
  exact: unknown[],
  dflt: unknown[],
  place: Place,
  ctx: FrameContext
): unknown[] | undefined {
  if (place.key === 'filters') return rebaseFilters(full, exact, dflt, place, ctx);

  if (full.length !== dflt.length || full.length !== exact.length) return undefined;

  return full.map((item, index) => rebaseNode(item, exact[index], dflt[index], place, ctx));
}

function rebaseNode(full: unknown, exact: unknown, dflt: unknown, place: Place, ctx: FrameContext): unknown {
  if (equal(full, dflt)) return full;

  if (isObject(full) && isObject(exact) && isObject(dflt)) {
    return Object.fromEntries(
      Object.keys(full).map((key) => [key, rebaseNode(full[key], exact[key], dflt[key], childPlace(place, key), ctx)])
    );
  }

  if (Array.isArray(full) && Array.isArray(exact) && Array.isArray(dflt)) {
    const listed = rebaseList(full, exact, dflt, place, ctx);

    if (listed !== undefined) return listed;
  }

  // A scalar, or a subtree that replaced another shape: moved as one, from the frame it was written for.
  const from = fromOf(full, exact, ctx);

  return isObject(full) ? rebased(full, place.path, from, ctx) : movedUnder(full, place, from, ctx);
}

/** `full` with every value that came from a format branch moved from that branch's frame. */
export function rebaseBranches<T>(full: T, exact: unknown, dflt: unknown, ctx: FrameContext): T {
  return untagLeaves(rebaseNode(full, exact, dflt, { path: '', parent: '', key: '' }, ctx)) as T;
}

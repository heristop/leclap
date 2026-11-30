// Fitting the layout to the cuts detected in the real film (scripts/detect-showcase-cuts.ts): where the footage of
// a recorded clip ends is something only the film knows, and every other boundary may be a frame or two off.
import { overlapAfter, type Group, type Piece } from './section-layout.logic';

// Cuts this close are one change of picture (a transition's frames score several times), and a run of cuts this
// regularly spaced is a strobe or a blink inside one section, not sections: only the run's two ends are kept.
const SAME_CHANGE = 0.2;
const STROBE_GAP = 0.6;

/** The cuts that can be boundaries between sections: one per change of picture, and no strobe's inner flashes. */
export function boundaryCuts(cuts: readonly number[]): number[] {
  const sorted = [...cuts].sort((a, b) => a - b);
  const changes = sorted.filter((cut, at) => at === 0 || cut - sorted[at - 1] >= SAME_CHANGE);

  return changes.filter((cut, at) => {
    const before = at > 0 ? cut - changes[at - 1] : Number.POSITIVE_INFINITY;
    const after = at + 1 < changes.length ? changes[at + 1] - cut : Number.POSITIVE_INFINITY;

    return before > STROBE_GAP || after > STROBE_GAP;
  });
}

// A boundary and a cut this close are the same moment; a transition shows its first cut within MOTION of starting.
const MATCH = 0.15;
const MOTION = 0.3;
// The shortest a clip plays when the cuts place it, and how finely the places between cuts are tried.
const MIN_CLIP = 1;
const GRID = 0.25;
const MAX_PLACES = 600;
// How far from the video's end the known sections after the clips may leave the last of them, to still fit.
const TAIL = 0.5;
// What a second of a clip's length moved off the proportional guess costs against one boundary on a real cut.
const DEVIATION = 1.5;

interface Fit {
  score: number;
  starts: number[];
}

interface Search {
  base: readonly Piece[];
  overlaps: readonly number[];
  places: readonly number[];
  cuts: readonly number[];
  length: number;
  memo: Map<string, Fit | null>;
}

const onCut = (search: Search, start: number, overlap: number): boolean =>
  search.cuts.some((cut) => cut >= start - MATCH && cut <= start + Math.min(overlap, MOTION) + MATCH);

// The last piece ends the video: a known one must land near its end, a clip takes what is left.
function lastFit(search: Search, piece: Piece, start: number): Fit | null {
  const { length } = search;

  if (piece.known) {
    const miss = Math.abs(start + piece.duration - length);

    return miss <= TAIL ? { score: (-DEVIATION * miss) / length, starts: [start] } : null;
  }

  const room = length - start;

  if (room < MIN_CLIP || room > piece.max) return null;

  return { score: (-DEVIATION * Math.abs(room - piece.duration)) / length, starts: [start] };
}

// Where the next piece may start: after a known one only one place, after a clip any place it could have ended.
function nextStarts(search: Search, at: number, start: number): number[] {
  const piece = search.base[at];
  const overlap = search.overlaps[at];

  if (piece.known) return [start + piece.duration - overlap];

  return search.places.filter(
    (place) => place >= start + MIN_CLIP - overlap && place <= start + piece.max - overlap + 1e-6
  );
}

function bestFrom(search: Search, at: number, start: number): Fit | null {
  const key = `${at}:${Math.round(start * 1000)}`;
  const seen = search.memo.get(key);

  if (seen !== undefined) return seen;

  const piece = search.base[at];
  const found = at === search.base.length - 1 ? lastFit(search, piece, start) : bestBranch(search, at, start);

  search.memo.set(key, found);

  return found;
}

function bestBranch(search: Search, at: number, start: number): Fit | null {
  const piece = search.base[at];
  const overlap = search.overlaps[at];
  const candidates = nextStarts(search, at, start).flatMap((place) => {
    const rest = bestFrom(search, at + 1, place);

    if (!rest) return [];

    const moved = piece.known ? 0 : Math.abs(place + overlap - start - piece.duration);
    const matched = onCut(search, place, overlap) ? 1 : 0;

    return [{ score: rest.score + matched - (DEVIATION * moved) / search.length, starts: [start, ...rest.starts] }];
  });

  return candidates.reduce<Fit | null>((best, fit) => (best === null || fit.score > best.score ? fit : best), null);
}

const placesFor = (base: readonly Piece[], length: number, cuts: readonly number[]): number[] => {
  const step = Math.max(GRID, length / MAX_PLACES);
  const grid = Array.from({ length: Math.floor(length / step) + 1 }, (_, at) => at * step);

  return [...new Set([...cuts, ...base.map((piece) => piece.start), ...grid])];
};

/**
 * The proportional fit, improved with the cuts: the clips' ends are placed so as many section boundaries as
 * possible land on a real cut, the known sections keeping their lengths and the whole still ending with the video.
 * Where no cut says otherwise a clip stays near its proportional length. The proportional fit when no placement
 * works out (so no cuts, or none that fit, change nothing).
 */
export function placedOnCuts(base: Piece[], length: number, cuts: readonly number[]): Piece[] {
  if (cuts.length === 0) return base;

  const overlaps = base.map((_piece, at) => overlapAfter(base, at));
  const search: Search = { base, overlaps, places: placesFor(base, length, cuts), cuts, length, memo: new Map() };
  const fit = bestFrom(search, 0, 0);

  if (!fit) return base;

  return fit.starts.map((start, at) => ({
    ...base[at],
    start,
    duration: (at === base.length - 1 ? length : fit.starts[at + 1] + overlaps[at]) - start,
  }));
}

const MIN_SPAN = 0.05;
const BASE_TOLERANCE = 0.6;
const RELATIVE_TOLERANCE = 0.08;

const nearest = (cuts: readonly number[], time: number): number | undefined =>
  [...cuts].sort((a, b) => Math.abs(a - time) - Math.abs(b - time)).at(0);

/**
 * Moves each span's start onto the real cut that is near it. A transition's motion shows from the moment it starts,
 * so that is where the cut is looked for; a dissolve may have left none, and the computed start then stands. A snap
 * that would leave a span shorter than its neighbours allow is dropped, so one cut serves one boundary.
 */
export function snapped(groups: Group[], cuts: readonly number[]): Group[] {
  const starts = groups.map((group) => group.start);

  for (let at = 1; at < groups.length; at += 1) {
    const tolerance = Math.max(BASE_TOLERANCE, RELATIVE_TOLERANCE * (groups[at - 1].end - starts[at - 1]));
    const cut = nearest(cuts, starts[at]);

    if (cut === undefined || Math.abs(cut - starts[at]) > tolerance) continue;

    const following = starts[at + 1] ?? Number.POSITIVE_INFINITY;

    if (cut > starts[at - 1] + MIN_SPAN && cut < following - MIN_SPAN) starts[at] = cut;
  }

  return groups.map((group, at) => ({
    ...group,
    start: starts[at],
    // The span before ends where this one starts, plus what the transition between them overlaps.
    end: at + 1 < groups.length ? starts[at + 1] + group.overlap : group.end,
  }));
}

// The template's rendering sections laid out on the video's seconds (section-timing.logic.ts decides what to do with
// the layout). A piece is one section the engine renders, with its length, how sure that length is, and how far the
// transition after it pulls the next piece back over it.
import { resolveSectionDurations } from 'ffmpeg-video-composer/src/core/timing/durations.ts';
import { knownDuration, type TimelineSection } from 'ffmpeg-video-composer/src/core/timing/timeline.ts';
import type { VideoTimeline, VideoTimelineSection } from 'ffmpeg-video-composer/src/core/timing/video-timeline.ts';

export interface Piece {
  /** The index, in the template as shown, of the section this came from (a partial ref's pieces share it). */
  origin: number;
  start: number;
  duration: number;
  /** False for a recorded clip, whose declared length is only the most it may play. */
  known: boolean;
  /** The length the template declares; for a clip, the most it may play. */
  max: number;
  /** The seconds the transition into the next piece asks for, before the shorter of the two caps it. */
  wanted: number;
}

// The timeline marks a section's length known whenever one is declared, but a recorded clip declares only its
// maximum: the engine's own `knownDuration` is what tells a length that is fixed from one only the video knows.
const lengthIsFixed = (descriptor: object, section: VideoTimelineSection): boolean => {
  const resolved = resolveSectionDurations(descriptor as { sections?: TimelineSection[] }).descriptor;
  const raw = resolved.sections?.[section.index];

  return section.durationKnown && raw !== undefined && knownDuration(raw) !== undefined;
};

const wantedAfter = (section: VideoTimelineSection, next: VideoTimelineSection | undefined): number => {
  if (next === undefined || section.transition === undefined || section.transition.type === 'cut') return 0;

  return section.transition.duration;
};

export const piecesOf = (descriptor: object, timeline: VideoTimeline, origin: readonly number[]): Piece[] =>
  timeline.sections.map((section, at) => ({
    origin: origin[section.index] ?? section.index,
    start: section.start,
    duration: section.duration,
    known: lengthIsFixed(descriptor, section),
    max: section.duration,
    wanted: wantedAfter(section, timeline.sections.at(at + 1)),
  }));

/** How much of piece `at` the next piece plays over: a transition overlaps both, capped to half the shorter. */
export const overlapAfter = (pieces: readonly Piece[], at: number): number => {
  const piece = pieces.at(at);
  const next = pieces.at(at + 1);

  if (!piece || !next) return 0;

  return Math.min(piece.wanted, Math.min(piece.duration, next.duration) / 2);
};

const withStarts = (pieces: Piece[]): Piece[] => {
  let cursor = 0;

  return pieces.map((piece, at, all) => {
    const start = cursor;

    cursor = start + piece.duration - overlapAfter(all, at);

    return { ...piece, start };
  });
};

const videoEnd = (pieces: readonly Piece[]): number => Math.max(0, ...pieces.map((p) => p.start + p.duration));

// One pass of sharing the room between the clips, or nothing when they could not hold it.
function shareRoom(pieces: Piece[], length: number, declared: number): Piece[] | undefined {
  const overlaps = pieces.reduce((sum, _piece, at) => sum + overlapAfter(pieces, at), 0);
  const known = pieces.filter((piece) => piece.known).reduce((sum, piece) => sum + piece.duration, 0);
  const room = length + overlaps - known;

  if (!(room > 0) || room > declared) return undefined;

  return pieces.map((piece) => (piece.known ? piece : { ...piece, duration: (room * piece.max) / declared }));
}

// The overlap of a transition depends on the lengths it joins, which sharing the room changes: a few passes settle it.
const PASSES = 4;

/**
 * The clips' real lengths, so the whole fills `length`: the known sections keep theirs, and what is left (the
 * video's length, plus the overlaps, less the known sections) is shared between the clips in proportion to the
 * maximum each declared. Nothing when there is no clip, or the clips could not hold that much: the caller stretches
 * the whole template instead. A clip never gets more than it declared, so no share needs redistributing.
 */
export function fitClips(pieces: Piece[], length: number): Piece[] | undefined {
  const clips = pieces.filter((piece) => !piece.known);
  const declared = clips.reduce((sum, piece) => sum + piece.max, 0);

  if (clips.length === 0 || clips.length === pieces.length) return undefined;

  const fitted = Array.from({ length: PASSES }).reduce<Piece[] | undefined>(
    (current) => current && shareRoom(current, length, declared),
    pieces
  );

  return fitted && withStarts(fitted);
}

/** The pieces stretched evenly so the whole ends at `length`. */
export const stretchTo = (pieces: Piece[], length: number): Piece[] => {
  const end = videoEnd(pieces);
  const scale = end > 0 ? length / end : 1;

  return pieces.map((piece) => ({ ...piece, start: piece.start * scale, duration: piece.duration * scale }));
};

/** A section of the template as shown: where it plays, and what the transition after it overlaps. */
export interface Group {
  index: number;
  start: number;
  end: number;
  /** The seconds the section after plays over this one: this ends where that one starts, plus it. */
  overlap: number;
}

/** The pieces as sections of the template as shown: a partial ref's pieces are one, first start to last end. */
export function grouped(pieces: readonly Piece[]): Group[] {
  const groups: Group[] = [];

  for (const [at, piece] of pieces.entries()) {
    const end = piece.start + piece.duration;
    const last = groups.at(-1);

    if (last?.index === piece.origin) {
      last.end = end;
      last.overlap = overlapAfter(pieces, at);
      continue;
    }

    groups.push({ index: piece.origin, start: piece.start, end, overlap: overlapAfter(pieces, at) });
  }

  return groups;
}

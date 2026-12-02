// Where each of a template's sections plays in its video, for the source screen to follow the film
// (template-source-screen.tsx). The placement is the engine's own (`videoTimeline`, the `leclap timeline` command):
// a transition pulls the next section back over the one it joins, a cut does not, and sections that render nothing
// (a form, the music) are left out. A `partial` ref is expanded from the template's own `partials` the way the
// engine does it, and plays as one span lit under the ref's position. Positions are the section's index in the
// template as shown.
//
// A published sample lists lengths its recorded footage did not keep (a clip declares its maximum, the take is
// shorter), so the placement is then fitted to the video's real length and snapped to its detected cuts.
import { expandPartialsSafe } from 'ffmpeg-video-composer/src/core/partials.ts';
import { videoTimeline, type VideoTimeline } from 'ffmpeg-video-composer/src/core/timing/video-timeline.ts';
import { boundaryCuts, placedOnCuts, snapped } from './cut-placement.logic';
import { fitClips, grouped, piecesOf, stretchTo, type Piece } from './section-layout.logic';

/** A section's index in the template's `sections`, and the video seconds it plays between. */
export interface SectionSpan {
  index: number;
  start: number;
  end: number;
}

const round = (value: number): number => Math.round(value * 1000) / 1000;

const placed = (descriptor: object): VideoTimeline | null => {
  try {
    return videoTimeline(descriptor);
  } catch {
    // A template the engine cannot place simply has nothing to follow.
    return null;
  }
};

interface Expanded {
  descriptor: object;
  /** For each expanded section, the index of the section of the shown template it came from. */
  origin: number[];
}

const asSections = (data: unknown): unknown[] | undefined => {
  const sections = (data as { sections?: unknown } | null)?.sections;

  return Array.isArray(sections) ? sections : undefined;
};

const expandedOf = (descriptor: object, sections: unknown[]): unknown[] | undefined => {
  const expansion = expandPartialsSafe({ ...descriptor, sections });

  return expansion.ok ? asSections(expansion.data) : undefined;
};

/**
 * The template with its partial refs replaced by the partials' sections, and where each of those came from. Each
 * ref is expanded on its own to learn how many sections it yields; the counts must add up to the whole expansion's,
 * or the template is left as written (its refs then render nothing here, and the section before stays lit).
 */
function expand(descriptor: object): Expanded {
  const sections = asSections(descriptor) ?? [];
  const identity = { descriptor, origin: sections.map((_, index) => index) };
  const whole = expandedOf(descriptor, sections);

  if (!whole) return identity;

  const origin: number[] = [];

  for (const [index, section] of sections.entries()) {
    const isRef = (section as { type?: unknown } | null)?.type === 'partial';
    const yielded = isRef ? expandedOf(descriptor, [section]) : [section];

    if (!yielded) return identity;

    origin.push(...yielded.map(() => index));
  }

  if (origin.length !== whole.length) return identity;

  return { descriptor: { ...descriptor, sections: whole }, origin };
}

const rounded = (groups: readonly SectionSpan[]): SectionSpan[] =>
  groups.map(({ index, start, end }) => ({ index, start: round(start), end: round(end) }));

// Clips take the difference when there are any that can; otherwise the whole template is stretched evenly.
const fitted = (pieces: Piece[], length: number, cuts: readonly number[]): Piece[] => {
  const proportional = fitClips(pieces, length);

  return proportional ? placedOnCuts(proportional, length, cuts) : stretchTo(pieces, length);
};

/**
 * The spans of the template's rendering sections, in the video's seconds. Given the video's real `videoLength`, a
 * clip (whose declared length is only a maximum) takes the difference and the known sections keep theirs; the
 * whole template is stretched instead when that cannot work (the player's timeline notches do the same). Given
 * the video's detected cuts, each boundary then settles on the cut near it. No spans when the template cannot be
 * placed.
 */
export function sectionSpans(
  descriptor: unknown,
  videoLength?: number,
  detected: readonly number[] = []
): SectionSpan[] {
  if (typeof descriptor !== 'object' || descriptor === null) return [];

  const { descriptor: expanded, origin } = expand(descriptor);
  const timeline = placed(expanded);

  if (!timeline || !(timeline.duration > 0)) return [];

  const cuts = boundaryCuts(detected);
  const natural = piecesOf(expanded, timeline, origin);
  const length = videoLength !== undefined && videoLength > 0 ? videoLength : undefined;

  if (length === undefined) return rounded(grouped(natural));

  return rounded(snapped(grouped(fitted(natural, length, cuts)), cuts));
}

/**
 * The section to light at `time`: the latest to have started, so inside a transition it is the one being entered.
 * Once the film runs past the last section that one stays lit; before the first starts, the first.
 */
export function activeSpan(spans: readonly SectionSpan[], time: number): SectionSpan | undefined {
  const started = spans.filter((span) => span.start <= time).at(-1);

  return started ?? spans.at(0);
}

/**
 * The section the screen lights at `time`, or none while the film has not started: a reader opening the page sees
 * the template from its head, and the screen only takes the film's lead once it plays or is scrubbed.
 */
export function followedSpan(spans: readonly SectionSpan[], time: number, started: boolean): SectionSpan | undefined {
  if (!started) return undefined;

  return activeSpan(spans, time);
}

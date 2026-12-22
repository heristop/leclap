import { useEffect, useState, type RefObject } from 'react';
import { sectionLineRanges, type LineRange } from './section-lines.logic';
import { useSceneCuts } from './use-scene-cuts';
import type { SectionSpan } from './section-timing.logic';
import { useSectionTiming } from './use-section-timing';

/** What the source screen needs to follow the film: each section's lines, the lit one, and how to seek to one. */
export interface SectionSync {
  /** Lines per section, by its position in the template's `sections`. */
  ranges: LineRange[];
  /** Each section's own `name`, by position, for labels. */
  names: Array<string | undefined>;
  /** Position of the section on screen, once the film has told its time. */
  active: number | undefined;
  /** The positions that play on screen: a form or the music has no start to seek to. */
  seekable: ReadonlySet<number>;
  seek: (index: number) => void;
}

interface Sections {
  sections?: Array<{ name?: unknown } | null>;
}

const parse = (text: string | undefined): Sections | undefined => {
  if (text === undefined) return undefined;

  try {
    return JSON.parse(text) as Sections;
  } catch {
    return undefined;
  }
};

// Seeking onto the exact start can land a frame short of it, which would light the section before.
const SEEK_NUDGE = 0.001;

const seekVideo = (video: HTMLVideoElement, time: number): void => {
  video.currentTime = time;
};

const NO_SECTIONS: ReadonlySet<number> = new Set();

/**
 * Ties the template's text to the film playing beside it: finds the `<video>` under `root` (the player owns it and
 * may mount or replace it after this does) and follows its time to the section it is in. Scrubbing is followed too,
 * since a seek fires the same events. `film` is the sample's id, whose detected cuts the section starts settle on
 * once they arrive. Nothing is bound without a `root`, so the watch page's plain source is inert.
 */
export function useSectionSync(
  text: string | undefined,
  root: RefObject<HTMLElement | null> | undefined,
  film?: string
): SectionSync | null {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [placed, setPlaced] = useState<{ spans: SectionSpan[]; seekable: ReadonlySet<number> }>();
  const [active, setActive] = useState<number>();
  const cuts = useSceneCuts(film);
  const timing = useSectionTiming();
  const descriptor = parse(text);

  useEffect(() => {
    const host = root?.current;

    if (!host) return () => {};

    const find = () => {
      setVideo(host.querySelector('video'));
    };
    const observer = new MutationObserver(find);

    find();
    observer.observe(host, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
    };
  }, [root]);

  useEffect(() => {
    if (!video || !timing || text === undefined) return () => {};

    const { followedSpan, sectionSpans } = timing;

    let spans: SectionSpan[] = [];
    // Until the film plays or is scrubbed the screen keeps the template's head in view, nothing lit.
    let started = !video.paused || video.currentTime > 0;
    const follow = () => {
      setActive(followedSpan(spans, video.currentTime, started)?.index);
    };
    const start = () => {
      started = true;
      follow();
    };
    // The film's real length is only known once its metadata is: the template is fitted to it then, and snapped to its cuts.
    const place = () => {
      spans = sectionSpans(parse(text), Number.isFinite(video.duration) ? video.duration : undefined, cuts);
      setPlaced({ spans, seekable: new Set(spans.map((span) => span.index)) });
      follow();
    };

    place();
    video.addEventListener('loadedmetadata', place);
    video.addEventListener('play', start);
    video.addEventListener('timeupdate', follow);
    video.addEventListener('seeking', start);
    video.addEventListener('seeked', follow);

    return () => {
      video.removeEventListener('loadedmetadata', place);
      video.removeEventListener('play', start);
      video.removeEventListener('timeupdate', follow);
      video.removeEventListener('seeking', start);
      video.removeEventListener('seeked', follow);
    };
  }, [video, text, cuts, timing]);

  const seek = (index: number) => {
    const span = placed?.spans.find((candidate) => candidate.index === index);

    if (!video || !span) return;

    seekVideo(video, span.start + SEEK_NUDGE);
    setActive(span.index);
  };

  if (!root) return null;

  return {
    ranges: text === undefined ? [] : sectionLineRanges(text),
    names: (descriptor?.sections ?? []).map((section) =>
      typeof section?.name === 'string' ? section.name : undefined
    ),
    active,
    seekable: placed?.seekable ?? NO_SECTIONS,
    seek,
  };
}

// Pure helpers of the evidence showcase rig: the fixed moments the contact sheets are taken at (rig.ts), and the
// capture rects and trims record.ts writes into content.json. No I/O here, so tests/repo can pin them.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** The part of `leclap timeline --json` the rig reads. */
export interface ShowcaseTimeline {
  fps: number;
  sections: { name: string; start: number; end: number; transition?: { duration: number } }[];
  cues: { section: string; name: string; time: number }[];
}

export interface Moment {
  frame: number;
  time: number;
  label: string;
}

const CUT_OFFSET_FRAMES = 2;

/** A cut sits in the middle of the transition that leaves a section: a hard cut (duration 0) is its section's end. */
function cutMoments(timeline: ShowcaseTimeline, frameAt: (time: number) => number): Omit<Moment, 'time'>[] {
  return timeline.sections.slice(0, -1).flatMap((section, index) => {
    const duration = section.transition?.duration ?? 0;
    const cut = frameAt(section.end - duration / 2);

    return [
      { frame: cut - CUT_OFFSET_FRAMES, label: `cut ${index + 1} −${CUT_OFFSET_FRAMES}f` },
      { frame: cut + CUT_OFFSET_FRAMES, label: `cut ${index + 1} +${CUT_OFFSET_FRAMES}f` },
    ];
  });
}

/** The middle of each comparison hold, from its `hold` and `hold-end` cues. */
function holdMoments(timeline: ShowcaseTimeline, frameAt: (time: number) => number): Omit<Moment, 'time'>[] {
  return timeline.cues.flatMap((cue) => {
    if (cue.name !== 'hold') return [];

    const end = timeline.cues.find((other) => other.section === cue.section && other.name === 'hold-end');

    if (!end) return [];

    return [{ frame: frameAt((cue.time + end.time) / 2), label: `${cue.section} mid-hold` }];
  });
}

/** The middle of each walkthrough step: from its cue to the next step's, the last one to the end of its section. */
function stepMoments(timeline: ShowcaseTimeline, frameAt: (time: number) => number): Omit<Moment, 'time'>[] {
  const steps = timeline.cues.filter((cue) => cue.name === 'walkthrough' || /^step\d+$/.test(cue.name));

  return steps.map((cue, index) => {
    const next = index + 1 < steps.length ? steps[index + 1] : null;
    const section = timeline.sections.find((item) => item.name === cue.section);
    const end = next && next.section === cue.section ? next.time : (section?.end ?? cue.time);

    return { frame: frameAt((cue.time + end) / 2), label: `${cue.section} mid-step ${index + 1}` };
  });
}

/**
 * The moments every contact sheet is taken at: 0.0 s, frame 1 (the first motion: frame 0 can be a held still, so
 * a jump between the two shows), 0.5 s, two frames either side of each cut, the middle of
 * each hold and each walkthrough step, and the last frame. One moment per frame, in frame order, inside the video.
 */
export function fixedMoments(timeline: ShowcaseTimeline, frameCount: number): Moment[] {
  function frameAt(time: number): number {
    return Math.round(time * timeline.fps);
  }

  const candidates = [
    { frame: 0, label: 'start' },
    { frame: 1, label: 'f1 first motion' },
    { frame: frameAt(0.5), label: '0.5 s' },
    ...cutMoments(timeline, frameAt),
    ...holdMoments(timeline, frameAt),
    ...stepMoments(timeline, frameAt),
    { frame: frameCount - 1, label: 'last frame' },
  ];
  const seen = new Set<number>();

  return candidates
    .filter((moment) => moment.frame >= 0 && moment.frame < frameCount)
    .sort((a, b) => a.frame - b.frame)
    .filter((moment) => {
      if (seen.has(moment.frame)) return false;

      seen.add(moment.frame);

      return true;
    })
    .map((moment) => ({ ...moment, time: moment.frame / timeline.fps }));
}

const SHEET_FILE = /^(?:moments|per-section)-\d+\.webp$/;

/** The contact sheets among `files` (an output folder's listing): a run removes them first, so none outlives it. */
export function staleSheets(files: string[]): string[] {
  return files.filter((file) => SHEET_FILE.test(file));
}

/**
 * Why content.json's tour steps don't match the times record.ts clicks at (`clicks`), or null when they do: the
 * synthesized cursor clicks at each step's `at`, so the take must click the page then, step for step.
 */
export function tourStepsProblem(steps: { at: number }[], clicks: number[]): string | null {
  if (steps.length !== clicks.length) {
    return `content.json: the tour has ${steps.length} steps, record.ts clicks ${clicks.length}`;
  }

  const moved = steps.findIndex((step, index) => step.at !== clicks[index]);

  if (moved === -1) return null;

  return `content.json: tour step ${moved + 1} is not at ${clicks[moved]} s, where record.ts clicks it`;
}

/** The caption burnt under a tile, escaped for drawtext: `mm\:ss.cc  f<frame>  <label>`. */
export function sheetLabel(moment: Moment): string {
  const minutes = Math.floor(moment.time / 60);
  const seconds = moment.time - minutes * 60;
  const clock = `${String(minutes).padStart(2, '0')}\\:${seconds.toFixed(2).padStart(5, '0')}`;

  return `${clock}  f${moment.frame}  ${moment.label}`;
}

/** A CSS box (recorded at one capture pixel per CSS pixel) as a whole-pixel rect, rounded outward, clamped. */
export function captureRect(box: Box, size: Size, pad = 0): Rect {
  const left = Math.max(0, Math.floor(box.x - pad));
  const top = Math.max(0, Math.floor(box.y - pad));
  const right = Math.min(size.width, Math.ceil(box.x + box.width + pad));
  const bottom = Math.min(size.height, Math.ceil(box.y + box.height + pad));

  return { x: left, y: top, w: right - left, h: bottom - top };
}

export interface SideRecording {
  trim: number;
  highlight?: Rect;
  redact?: Rect[];
}

export interface ViewportRecording {
  sides: SideRecording[];
  spotlight?: Rect;
  focus?: (Rect | null)[];
}

export type Recording = Partial<Record<string, ViewportRecording>>;

interface ContentViewport {
  name: string;
  sides: Record<string, unknown>[];
  steps?: Record<string, unknown>[];
  [key: string]: unknown;
}

interface Content {
  viewports: ContentViewport[];
  [key: string]: unknown;
}

/**
 * A content side with a fresh recording's trim, highlight and redactions. A recording without a highlight or
 * redactions keeps the side's old ones: re-recording never drops a mark someone set by hand.
 */
function withSide(side: Record<string, unknown>, recorded: SideRecording | undefined): Record<string, unknown> {
  if (!recorded) return side;

  return {
    ...side,
    trim: recorded.trim,
    ...(recorded.highlight && { highlight: recorded.highlight }),
    ...(recorded.redact && { redact: recorded.redact }),
  };
}

function withFocus(steps: Record<string, unknown>[], focus: (Rect | null)[]): Record<string, unknown>[] {
  return steps.map((step, index) => {
    const { focus: _previous, ...rest } = step;
    const rect = focus[index];

    return rect ? { ...rest, focus: rect } : rest;
  });
}

/** A copy of the content with each recorded viewport's trims, highlights, redactions, spotlight and step focus. */
export function applyRecording<T extends Content>(content: T, recording: Recording): T {
  const names = new Set(content.viewports.map((viewport) => viewport.name));
  const missing = Object.keys(recording).find((name) => !names.has(name));

  if (missing) throw new Error(`content.json has no viewport named ${missing}`);

  const viewports = content.viewports.map((viewport) => {
    const recorded = recording[viewport.name];

    if (!recorded) return viewport;

    return {
      ...viewport,
      ...(recorded.spotlight && { spotlight: recorded.spotlight }),
      ...(recorded.focus && viewport.steps && { steps: withFocus(viewport.steps, recorded.focus) }),
      sides: viewport.sides.map((side, index) => withSide(side, recorded.sides[index])),
    };
  });

  return { ...content, viewports };
}

// Where a synthesized cursor clicks in a step's focus region (docs/evidence-video.md, "Synthesize the cursor").
const SYNTH_X = 0.4;
const SYNTH_Y = 0.45;

/**
 * A walkthrough focus region of up to `want` capture pixels whose synthesized click point (40% across, 45% down)
 * is `point`, shrunk where an edge of the capture would cut it, so the region stays inside the capture.
 */
export function focusAround(point: { x: number; y: number }, want: { w: number; h: number }, size: Size): Rect {
  const w = Math.floor(Math.min(want.w, (size.width - point.x) / (1 - SYNTH_X), point.x / SYNTH_X));
  const h = Math.floor(Math.min(want.h, (size.height - point.y) / (1 - SYNTH_Y), point.y / SYNTH_Y));

  return { x: Math.round(point.x - SYNTH_X * w), y: Math.round(point.y - SYNTH_Y * h), w, h };
}

// beat_grid_low_confidence: an analysed beat grid (global.beats with `usable: false`, as `leclap beats`,
// the analyze_music MCP tool or the Node compile report it) whose music has no reliable pulse. Cuts and
// hits on such a grid land on nothing the viewer hears, so the advice is to pace by phrases instead.
// Advisory, like the pacing lint: it never enters `errors`. The cover advisory (cover_needs_assembly: global.cover
// replaces frame 0 inside the assembly graph, which only runs with two sections or more) rides in this module: both
// read the timeline of the whole video.

import type { MotionWarning } from './motion-lint';
import { COVER_MAX_SECONDS, resolveCover } from '../editor/utils/cover-time';

type BeatsView = { usable?: unknown; confidence?: unknown };

export function beatGridAdvisories(template: unknown): MotionWarning[] {
  const beats = (template as { global?: { beats?: BeatsView } } | null)?.global?.beats;

  if (beats?.usable !== false) return [];

  const confidence = typeof beats.confidence === 'number' ? ` (confidence ${beats.confidence})` : '';

  return [
    {
      path: 'global.beats',
      code: 'beat_grid_low_confidence',
      severity: 'warn',
      message: `The analysed music has no reliable pulse${confidence}: beat and bar references land on nothing audible`,
      hint: 'Pace by phrases: set section lengths in seconds and time entrances to the words, or pick a track with a clear beat.',
    },
  ];
}

function seconds(value: number): number {
  return Math.round(value * 1000) / 1000;
}

// cover_time_clamped: `global.cover.at` resolves past the end of the video or past COVER_MAX_SECONDS; the cover uses
// the last frame inside that bound. A time that cannot be placed is the validator's cover_time_invalid instead.
function coverClamped(view: { global?: { cover?: { at?: number | string } } }, fps: number): MotionWarning[] {
  const at = view.global?.cover?.at;

  if (at === undefined) return [];

  try {
    const moment = resolveCover(at, view, fps);

    if (!moment.clamped) return [];

    return [
      {
        path: 'global.cover.at',
        code: 'cover_time_clamped',
        severity: 'warn',
        message: `global.cover.at "${at}" is ${seconds(moment.authored)} s: the cover uses the frame at ${seconds(moment.at)} s (the bound is the end of the video, or ${COVER_MAX_SECONDS} s)`,
        hint: 'Name a moment inside the first 10 seconds, or accept the last frame inside the bound as the first frame.',
      },
    ];
  } catch {
    return [];
  }
}

export function coverAdvisories(template: unknown): MotionWarning[] {
  const view = template as {
    global?: { cover?: { at?: number | string }; fps?: unknown };
    sections?: unknown[];
  } | null;

  if (!view?.global?.cover) return [];

  const fps = typeof view.global.fps === 'number' ? view.global.fps : 30;

  if ((view.sections?.length ?? 0) > 1) return coverClamped(view, fps);

  return [
    {
      path: 'global.cover',
      code: 'cover_needs_assembly',
      severity: 'warn',
      message: 'global.cover is ignored: the video has one section, so there is no assembly to replace frame 0 in',
      hint: 'Add a second section, or remove global.cover.',
    },
  ];
}

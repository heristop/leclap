// The platform-free half of the poster: which moment it shows, how it is encoded (the FFmpeg arguments) and
// what its footer says. Node (services/poster-node.ts) and the browser (platform/poster/poster-browser.ts) run
// this same plan, so a poster is the same frame, encoded with the same arguments, on every surface.
import { escapeHtml } from '@/core/html/html-entities';
import { HTML_LAYER_DENSITY } from '@/core/html/html-layer';
import type { Poster } from '../../schemas/poster.schemas';
import { CAPTION_FADE } from '../../schemas/evidence-mode-rules';
import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveFormat } from '@/core/formats/resolve';
import { sectionHolds } from '@/core/timing/section-holds';
import { snapshotMoments } from '@/core/timing/snapshot-times';
import { videoTimeline } from '@/core/timing/video-timeline';
import type { TemplateDescriptor } from '@/core/types';

const WEBP_QUALITY = '88';

export const WEBP_MISSING = /Unknown encoder 'libwebp'|Encoder \(codec webp\) not found|Unrecognized option 'quality'/i;

export type PosterErrorCode = 'poster_webp_unavailable' | 'poster_failed';

export class PosterError extends Error {
  constructor(
    message: string,
    readonly code: PosterErrorCode,
    readonly hint?: string
  ) {
    super(message);
    this.name = 'PosterError';
  }
}

type Bag = Record<string, unknown>;

export function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The first comparison hold in output time (`comparisonHoldSpan` placed in its section); undefined without one. */
export function firstHold(descriptor: TemplateDescriptor): { from: number; to: number } | undefined {
  return sectionHolds(descriptor).at(0);
}

const WALKTHROUGH_CUE = 'walkthrough';
const WALKTHROUGH_STEP_CUES = /^step[2-9]$/;
const WALKTHROUGH_POSTER_DELAY = 1;

/**
 * The first walkthrough step in output time: the `walkthrough` cue to the next step's cue (`step2`..), or, for the
 * last step, where the next section starts to show (a transition overlaps the two). Undefined without the cue.
 */
export function firstWalkthroughSpan(descriptor: TemplateDescriptor): { start: number; end: number } | undefined {
  const { cues, sections } = videoTimeline(descriptor);
  const first = cues.find((cue) => cue.name === WALKTHROUGH_CUE);

  if (!first) return undefined;

  const section = sections.find((placed) => placed.name === first.section && placed.end > first.time);
  const next = cues
    .filter((cue) => cue.section === first.section && WALKTHROUGH_STEP_CUES.test(cue.name) && cue.time > first.time)
    .map((cue) => cue.time);
  const following = section === undefined ? undefined : sections[sections.indexOf(section) + 1];
  const shown = Math.min(section?.end ?? first.time, following?.start ?? Infinity);
  const end = Math.max(first.time, Math.min(...next, shown));

  return { start: first.time, end: Number(end.toFixed(6)) };
}

/**
 * The middle of the first comparison hold, in output time; else one second into the first walkthrough step, held
 * on its caption at full opacity (faded in, not yet fading out); without either, the middle of the video.
 */
export function defaultPosterTime(descriptor: TemplateDescriptor): number {
  const hold = firstHold(descriptor);

  if (hold) return Number(((hold.from + hold.to) / 2).toFixed(6));

  const step = firstWalkthroughSpan(descriptor);

  if (step) {
    const latest = Math.max(step.start + CAPTION_FADE, step.end - CAPTION_FADE);

    return Number(Math.min(step.start + WALKTHROUGH_POSTER_DELAY, latest).toFixed(6));
  }

  return Number((videoTimeline(descriptor).duration / 2).toFixed(6));
}

export function posterOf(descriptor: unknown): Poster | undefined {
  const global = isBag(descriptor) ? descriptor.global : undefined;

  return isBag(global) && isBag(global.poster) ? global.poster : undefined;
}

/** The poster moment: `at` as given, else `global.poster.at` (seconds or a time reference), else the default. */
export function posterTime(descriptor: TemplateDescriptor, at?: number): number {
  if (at !== undefined) return at;

  const authored = posterOf(descriptor)?.at;

  if (authored === undefined) return defaultPosterTime(descriptor);

  return snapshotMoments(descriptor, { at: [authored] }).at(0)?.time ?? defaultPosterTime(descriptor);
}

/** The render's values the poster's video was drawn with. */
export interface PosterDescriptorOptions {
  /** The field values the render expanded the template with (`ProjectConfig.fields`). */
  fields?: Readonly<Record<string, unknown>>;
  /** The `{{ project.* }}` values of the render (`ProjectConfig.project`). */
  project?: Readonly<Record<string, unknown>>;
  /** The format the render selected; the base composition without it. */
  format?: string;
}

/**
 * The template as the render drew it: expanded with its fields, then resolved for the format. The poster reads its
 * moment and footer from this, so every surface builds it here. A template that does not expand stands as authored
 * (the render reports that itself).
 */
export function posterDescriptor(
  template: TemplateDescriptor,
  options: PosterDescriptorOptions = {}
): TemplateDescriptor {
  const expansion = expandSectionsSafe(template, options.fields, { project: options.project });

  return resolveFormat((expansion.ok ? expansion.data : template) as TemplateDescriptor, options.format).descriptor;
}

/** What the poster reads of the rendered video. */
export interface PosterProbe {
  width: number;
  height: number;
  duration: number;
}

function clock(seconds: number): string {
  const whole = Math.round(seconds);

  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** The size the bar prints next to "MB": megabytes of 1 000 000 bytes, one decimal. */
export function posterMegabytes(bytes: number): string {
  return (bytes / 1_000_000).toFixed(1);
}

const PLACEHOLDER = /\{\{\s*poster\.(name|duration|megabytes|progress)\s*\}\}/g;

export function fillFooter(html: string, values: Record<string, string>): string {
  return html.replace(PLACEHOLDER, (_match, name: string) => escapeHtml(values[name]));
}

export function encodeArgs(video: string, at: number, out: string, footer?: { png: string; height: number }): string[] {
  const input = ['-y', '-ss', at.toFixed(3), '-i', video];
  const encode = ['-frames:v', '1', '-c:v', 'libwebp', '-quality', WEBP_QUALITY, '-update', '1', out];

  // WebP stores BT.601 YUV and the render is BT.709: re-encoded into BT.601, else every colour shifts (the footer
  // path goes through the overlay's own conversion).
  if (!footer) return [...input, '-vf', 'scale=out_color_matrix=bt601:out_range=tv,format=yuv420p', ...encode];

  const stacked =
    `[0:v]pad=w=iw:h=ih+${footer.height}:x=0:y=0:color=black[p];` +
    `[1:v]scale=iw/${HTML_LAYER_DENSITY}:ih/${HTML_LAYER_DENSITY}[f];[p][f]overlay=x=0:y=main_h-overlay_h:format=auto`;

  return [...input, '-i', footer.png, '-filter_complex', stacked, ...encode];
}

export function placed(requested: number, info: PosterProbe, fps: number): { at: number; warnings: string[] } {
  const lastFrame = Math.max(0, info.duration - 1 / fps);

  if (requested <= lastFrame) return { at: requested, warnings: [] };

  return {
    // Rounded DOWN to the millisecond: rounding up (0.9667 -> 0.967) seeks past the last frame, and FFmpeg then
    // writes an empty file without failing.
    at: Math.floor(lastFrame * 1000) / 1000,
    warnings: [
      `poster time ${requested}s is past the end of the video (${info.duration.toFixed(2)}s): using the last frame`,
    ],
  };
}

/** The values a footer's `{{ poster.* }}` placeholders take: the name, the clock, the size and how far in the frame is. */
export function footerValues(name: string, sizeBytes: number, info: PosterProbe, at: number): Record<string, string> {
  return {
    name,
    duration: clock(info.duration),
    megabytes: posterMegabytes(sizeBytes),
    progress: (info.duration > 0 ? Math.min(1, at / info.duration) : 0).toFixed(3),
  };
}

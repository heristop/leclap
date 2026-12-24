// Reads the two captures of every `comparison` section layout before anything encodes: their size (contain
// fit, orientation, the focus zoom) and their length. A capture that is too short, or that does not match its
// partner, stops the render with a message naming the numbers, never a pane frozen on its last frame or a
// distorted one. A host that cannot probe, or a capture that fails to, yields null: the pane falls back to
// the authored `panes[i].size`. A `walkthrough` layout's one capture is probed the same way, into a one-size list.

import type { FFMpegInfos, Section } from '@/core/types';
import type { ComparisonLayout, WalkthroughLayout } from '../schemas/layout.schemas';
import { BaseError } from '../core/errors/BaseError';
import { classifyLayoutSource, walkthroughCapture, type LayoutSectionRef } from '@/core/layout/sources';
import type AbstractFFmpeg from '../platform/ffmpeg/AbstractFFmpeg';

export interface ComparisonSource {
  w: number;
  h: number;
  /** Seconds, or null when the container reports no length (the too-short check is then skipped). */
  duration: number | null;
}

export type ComparisonSourceCode =
  | 'comparison_source_too_short'
  | 'comparison_source_mismatch'
  | 'comparison_rect_outside_source'
  | 'walkthrough_rect_outside_source';

export class ComparisonSourceError extends BaseError {
  constructor(
    public readonly code: ComparisonSourceCode,
    message: string
  ) {
    super(`[${code}] ${message}`);
  }
}

export interface ComparisonProbeDeps {
  ffmpeg: AbstractFFmpeg;
  /** `--video` bindings: a name a pane `source` may use, and the capture it stands for. */
  userVideoPaths?: Record<string, string>;
  sourceInfos: (url: string) => Promise<FFMpegInfos>;
  /** Whether a path is an existing plain file; a binding that is not one is not probed. */
  isFile?: (path: string) => Promise<boolean>;
  /** Advisories that do not stop the render (a walkthrough capture shorter than its clip). */
  warn?: (message: string) => void;
  /** Captures whose length the host already compared with their clip: their short-capture advisory is its own. */
  lengthsReported?: ReadonlySet<string>;
}

const LABELS = ['before', 'after'] as const;
// Codec even-rounding (393x851 stored as 392x850) is not a different capture.
const SIZE_TOLERANCE = 2;
// A recorder's container length is rounded to a frame or two.
const LENGTH_TOLERANCE = 0.1;

function seconds(value: number): string {
  return value.toFixed(2);
}

function displaySize(infos: FFMpegInfos): { w: number; h: number } | null {
  if (!infos.width || !infos.height) return null;

  const turned = (infos.traits?.rotation ?? 0) % 180 !== 0;

  return turned ? { w: infos.height, h: infos.width } : { w: infos.width, h: infos.height };
}

// A URL scheme (http:, concat:, subfile:…) makes FFmpeg open something other than a file.
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const DRIVE = /^[A-Za-z]:[/\\]/;

// Only a resolved local file is probed: a `--video` binding the host handed us. A pane source written in the
// template (a path, a URL, `concat:…`) is untrusted text and is never handed to ffprobe; it keeps the
// authored `panes[].size`.
function isPlainPath(url: string): boolean {
  return !url.startsWith('-') && !url.includes('\0') && (DRIVE.test(url) || !SCHEME.test(url));
}

async function probeSource(url: string, deps: ComparisonProbeDeps): Promise<ComparisonSource | null> {
  if (!isPlainPath(url)) return null;

  try {
    if (deps.isFile && !(await deps.isFile(url))) return null;

    const infos = await deps.sourceInfos(url);
    const size = displaySize(infos);

    if (!size) return null;

    return { ...size, duration: infos.duration ?? infos.tagDuration ?? null };
  } catch {
    return null;
  }
}

/** A probed layout's captures in pane order: a comparison's two panes, a walkthrough's one source. */
type ProbedLayout = ComparisonLayout | WalkthroughLayout;

function probedPanes(layout: ProbedLayout): ReadonlyArray<{ source: string }> {
  return layout.type === 'walkthrough' ? [{ source: layout.source }] : layout.panes;
}

function captureOf(
  pane: { source: string },
  owner: string,
  sections: readonly LayoutSectionRef[],
  deps: ComparisonProbeDeps,
  walkthrough: boolean
): Promise<ComparisonSource | null> {
  const classify = walkthrough ? walkthroughCapture : classifyLayoutSource;
  const source = classify(pane.source, sections, owner, deps.userVideoPaths);
  const path = ownBinding(source, owner, deps) ?? boundMedia(source, pane.source, deps);

  return path ? probeSource(path, deps) : Promise.resolve(null);
}

type ClassifiedSource = ReturnType<typeof classifyLayoutSource>;

/** A walkthrough on a project_video section naming itself reads the section's own binding. */
function ownBinding(source: ClassifiedSource, owner: string, deps: ComparisonProbeDeps): string | undefined {
  if (source?.kind !== 'clip' || source.section !== owner) return undefined;

  return deps.userVideoPaths?.[owner];
}

/** Only a --video binding is probed: a moving media source whose URL is the one bound to its name. */
function boundMedia(source: ClassifiedSource, name: string, deps: ComparisonProbeDeps): string | undefined {
  if (source?.kind !== 'media' || source.still) return undefined;

  return deps.userVideoPaths?.[name] === source.url ? source.url : undefined;
}

function assertLongEnough(section: string, layout: ComparisonLayout, captures: (ComparisonSource | null)[]): void {
  for (const [index, pane] of layout.panes.entries()) {
    const length = captures[index]?.duration;

    if (length === null || length === undefined) continue;

    const from = pane.trim?.from ?? 0;
    const [part, shown] = layout.still === undefined ? ['duration', layout.duration] : ['still', layout.still];
    const needed = from + shown;

    if (length + LENGTH_TOLERANCE >= needed) continue;

    throw new ComparisonSourceError(
      'comparison_source_too_short',
      `section "${section}" ${LABELS[index]} pane: the capture holds ${seconds(length)}s but trim ${from}s + ${part} ` +
        `${shown}s needs ${seconds(needed)}s (${seconds(needed - length)}s short)`
    );
  }
}

function assertMatching(section: string, captures: (ComparisonSource | null)[]): void {
  const [before, after] = captures;

  if (!before || !after) return;

  if (Math.abs(before.w - after.w) <= SIZE_TOLERANCE && Math.abs(before.h - after.h) <= SIZE_TOLERANCE) return;

  throw new ComparisonSourceError(
    'comparison_source_mismatch',
    `section "${section}": captures must have the same pixel size because focus/spotlight rects are in capture ` +
      `pixels; got ${LABELS[0]} is ${before.w}x${before.h}, ${LABELS[1]} is ${after.w}x${after.h}`
  );
}

type Tuple = readonly [number, number, number, number];
type RectEntry = { rect?: Tuple; rects?: readonly [Tuple, Tuple]; space?: 'source' | 'canvas' } | undefined;

// The capture rects of a layout, each with the panes it is read against: a shared rect against both, a per-pane
// rect against its own pane.
function captureRects(layout: ComparisonLayout): Array<{ name: string; rect: Tuple; panes: number[] }> {
  const entries: Array<[string, RectEntry]> = [
    ['focus', layout.focus],
    ['spotlight', layout.spotlight],
    ['outline', layout.outline],
  ];

  const crops = layout.panes.flatMap(({ crop }, pane) => {
    if (!crop) return [];

    const rect: Tuple = [crop.x, crop.y, crop.w, crop.h];

    return [{ name: `panes[${pane}].crop`, rect, panes: [pane] }];
  });
  const pointed = entries.flatMap(([name, entry]) => {
    if (!entry || entry.space === 'canvas') return [];

    if (entry.rects) return entry.rects.map((rect, pane) => ({ name: `${name}.rects[${pane}]`, rect, panes: [pane] }));

    return entry.rect ? [{ name: `${name}.rect`, rect: entry.rect, panes: [0, 1] }] : [];
  });

  return [...crops, ...pointed];
}

function assertRectsInside(section: string, layout: ComparisonLayout, captures: (ComparisonSource | null)[]): void {
  for (const { name, rect, panes } of captureRects(layout)) {
    const [x, y, w, h] = rect;

    for (const index of panes) {
      const capture = captures[index];

      if (!capture || (x + w <= capture.w + 1 && y + h <= capture.h + 1)) continue;

      throw new ComparisonSourceError(
        'comparison_rect_outside_source',
        `section "${section}": ${name} [${x}, ${y}, ${w}, ${h}] leaves the ${LABELS[index]} capture ` +
          `(${capture.w}x${capture.h})`
      );
    }
  }
}

// The seconds a section plays, as a number or numeric text (as the CLI reads clipSeconds); null otherwise.
function sectionSeconds(section: Section): number | null {
  const clip = (section as { options?: { duration?: unknown } }).options?.duration;
  const value = typeof clip === 'string' && clip.trim() !== '' ? Number(clip) : clip;

  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// Whether the host already compared this capture's length with its clip.
function reportedByHost(layout: WalkthroughLayout, deps: ComparisonProbeDeps): boolean {
  const url = deps.userVideoPaths?.[layout.source];

  return url !== undefined && deps.lengthsReported?.has(url) === true;
}

// A walkthrough capture shorter than its clip freezes on its last frame: an advisory, not a refusal (the
// partial's plain `video` pane never refused it either).
function warnIfShort(
  section: Section,
  layout: WalkthroughLayout,
  capture: ComparisonSource | null,
  deps: ComparisonProbeDeps
): void {
  const length = capture?.duration;
  const clip = sectionSeconds(section);

  if (length === null || length === undefined || clip === null) return;

  if (reportedByHost(layout, deps)) return;

  const from = layout.trim?.from ?? 0;
  const needed = from + clip;

  if (length + LENGTH_TOLERANCE >= needed) return;

  deps.warn?.(
    `[walkthrough_source_too_short] section "${section.name}": the capture holds ${seconds(length)}s but trim ` +
      `${from}s + duration ${clip}s needs ${seconds(needed)}s, so its last ${seconds(needed - length)}s freeze on ` +
      'the last frame'
  );
}

// A walkthrough's focus regions are in capture pixels, read against its one probed capture.
function assertStepRectsInside(section: string, layout: WalkthroughLayout, capture: ComparisonSource | null): void {
  for (const [index, step] of (layout.focus?.steps ?? []).entries()) {
    const rect = step.rect;

    if (!capture || !rect || (rect.x + rect.w <= capture.w + 1 && rect.y + rect.h <= capture.h + 1)) continue;

    throw new ComparisonSourceError(
      'walkthrough_rect_outside_source',
      `section "${section}": focus.steps[${index}].rect [${rect.x}, ${rect.y}, ${rect.w}, ${rect.h}] leaves the ` +
        `capture (${capture.w}x${capture.h})`
    );
  }
}

/**
 * The probed `{ w, h, duration }` of each pane, by section name, for every section with a comparison layout (two
 * panes) or a walkthrough layout (one).
 */
export async function probeComparisonSources(
  sections: readonly Section[],
  deps: ComparisonProbeDeps
): Promise<Record<string, Array<ComparisonSource | null>>> {
  const refs = sections as unknown as readonly LayoutSectionRef[];
  const cannotProbe = deps.ffmpeg.probeUnavailableReason !== null;
  const owners = sections.filter((section) => {
    const type = (section as { layout?: { type: string } }).layout?.type;

    return type === 'comparison' || type === 'walkthrough';
  });
  const probed = await Promise.all(
    owners.map(async (section) => {
      const layout = (section as unknown as { layout: ProbedLayout }).layout;
      const panes = probedPanes(layout);
      const captures = cannotProbe
        ? panes.map(() => null)
        : await Promise.all(
            panes.map((pane) => captureOf(pane, section.name, refs, deps, layout.type === 'walkthrough'))
          );

      return { section, layout, captures };
    })
  );

  // Checked in section order, so the first failing section is the one reported.
  for (const { section, layout, captures } of probed) {
    if (layout.type === 'walkthrough') {
      assertStepRectsInside(section.name, layout, captures[0]);
      warnIfShort(section, layout, captures[0], deps);
      continue;
    }

    assertLongEnough(section.name, layout, captures);
    assertMatching(section.name, captures);
    assertRectsInside(section.name, layout, captures);
  }

  return Object.fromEntries(probed.map(({ section, captures }) => [section.name, captures]));
}

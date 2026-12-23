import { declaresViewports } from './evidence-template.js';

// A capture is checked against the viewport it is filed under: the size its viewport declares (on the item, or by
// name in `leclap.config.json`) times one factor, and the rects drawn on it, which are in capture pixels.

export interface CaptureFinding {
  path: string;
  code:
    | 'capture_size_mismatch'
    | 'evidence_rect_outside_capture'
    | 'evidence_redact_outside_capture'
    | 'evidence_close_up_outside_capture'
    | 'walkthrough_capture_too_short'
    | 'capture_not_probed';
  /** Absent for a warning; `info` for a capture whose size could not be read. */
  severity?: 'info';
  message: string;
  hint: string;
}

/** The size a capture displays at, and its length in seconds when the container reports one. */
export type CaptureProbe = (file: string) => Promise<{ width: number; height: number; duration?: number } | null>;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Size {
  width: number;
  height: number;
  duration?: number;
}

interface ViewportSide {
  capture?: unknown;
  trim?: unknown;
  highlight?: unknown;
  redact?: unknown;
  closeUp?: unknown;
}

/** A `viewports[]` item of the content, as far as these checks read it. */
export interface ViewportItem {
  name?: unknown;
  mode?: unknown;
  clipSeconds?: unknown;
  width?: unknown;
  height?: unknown;
  zoom?: unknown;
  spotlight?: unknown;
  sides?: readonly ViewportSide[];
  /** A walkthrough's steps; a step's `focus` is a rect on its one capture. */
  steps?: unknown;
}

/** A `viewports[]` entry of `leclap.config.json`. */
export interface ProjectViewport {
  name: string;
  width: number;
  height: number;
}

const MAX_SCALE = 4;
const ERROR_CODES: readonly CaptureFinding['code'][] = [
  'capture_size_mismatch',
  'evidence_redact_outside_capture',
  'evidence_close_up_outside_capture',
];
// Encoders round an odd size to even: a pixel or two either way is the same capture.
const ROUNDING = 2;

/** The factor k of a capture against its declared size, or null when no k in [1, 4] fits both axes. */
export function captureScale(capture: Size, declared: Size): number | null {
  if (capture.width < declared.width - ROUNDING || capture.width > declared.width * MAX_SCALE + ROUNDING) return null;

  const scale = capture.width / declared.width;

  return Math.abs(capture.height - declared.height * scale) <= ROUNDING ? scale : null;
}

function isSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

// The item's own size wins over the project's entry of the same name.
function declaredSize(item: ViewportItem, declared: readonly ProjectViewport[]): Size | null {
  if (isSize(item.width) && isSize(item.height)) return { width: item.width, height: item.height };

  const entry = declared.find((viewport) => viewport.name === item.name);

  return entry ? { width: entry.width, height: entry.height } : null;
}

function isRect(value: unknown): value is Rect {
  if (typeof value !== 'object' || value === null) return false;

  const rect = value as Record<string, unknown>;

  return ['x', 'y', 'w', 'h'].every((key) => typeof rect[key] === 'number');
}

function rectFinding(path: string, rect: Rect, capture: Size): CaptureFinding[] {
  if (rect.x + rect.w <= capture.width && rect.y + rect.h <= capture.height) return [];

  return [
    {
      path,
      code: 'evidence_rect_outside_capture',
      message: `the rect ends at ${rect.x + rect.w}×${rect.y + rect.h}, past the ${capture.width}×${capture.height} capture`,
      hint: `The capture is ${capture.width}×${capture.height}: rects are in capture pixels, not CSS pixels (multiply by the device pixel ratio).`,
    },
  ];
}

// The render stops on a close-up that leaves its capture, so it is an error here, before anything encodes.
function closeUpFindings(path: string, rect: unknown, capture: Size): CaptureFinding[] {
  if (!isRect(rect)) return [];

  return rectFinding(path, rect, capture).map((finding) => ({
    ...finding,
    code: 'evidence_close_up_outside_capture' as const,
  }));
}

// A redact rect the engine would clamp is a half-covered secret: every rect must lie fully inside the capture.
function redactFindings(path: string, rects: unknown, capture: Size): CaptureFinding[] {
  if (!Array.isArray(rects)) return [];

  return rects.flatMap((rect, index) => {
    if (!isRect(rect)) return [];

    if (rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= capture.width && rect.y + rect.h <= capture.height) return [];

    return [
      {
        path: `${path}[${index}]`,
        code: 'evidence_redact_outside_capture' as const,
        message: `the redact rect ends at ${rect.x + rect.w}×${rect.y + rect.h}, past the ${capture.width}×${capture.height} capture`,
        hint: `The capture is ${capture.width}×${capture.height}: redact rects are in capture pixels and must lie fully inside it, or part of what they hide would show.`,
      },
    ];
  });
}

function notProbed(path: string, file: string): CaptureFinding {
  return {
    path,
    code: 'capture_not_probed',
    severity: 'info',
    message: `${file} could not be read, so its size and its rects were not checked`,
    hint: 'Install FFmpeg with ffprobe on PATH (leclap diagnose) to check the captures against their viewports.',
  };
}

function sizeFinding(path: string, capture: Size, declared: Size): CaptureFinding[] {
  if (captureScale(capture, declared) !== null) return [];

  const wanted = `${declared.width}×${declared.height}`;

  return [
    {
      path,
      code: 'capture_size_mismatch',
      message: `the capture is ${capture.width}×${capture.height}, its viewport declares ${wanted}`,
      hint: `Record at ${wanted} (or a multiple of it up to ${MAX_SCALE}×, for a HiDPI capture).`,
    },
  ];
}

// The walkthrough partial's own clipSeconds, and a recorder's container length rounded to a frame or two.
const DEFAULT_CLIP_SECONDS = 6;
const LENGTH_TOLERANCE = 0.1;

// Seconds, or m:ss, as the evidence `time` keys read; null for anything else.
function secondsOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;

  if (typeof value !== 'string') return null;

  const match = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(value);

  return match ? Number(match.at(1) ?? 0) * 60 + Number(match[2]) : null;
}

// A walkthrough capture shorter than trim + clipSeconds renders a frozen tail: a warning, the render still runs.
function lengthFinding(
  path: string,
  item: ViewportItem,
  side: ViewportSide,
  capture: Size,
  measured?: Set<string>
): CaptureFinding[] {
  if (item.mode !== 'walkthrough' || capture.duration === undefined) return [];

  // A length that does not read as seconds is not guessed: the engine could not read it either.
  const trim = side.trim === undefined ? 0 : secondsOf(side.trim);
  const clip = item.clipSeconds === undefined ? DEFAULT_CLIP_SECONDS : secondsOf(item.clipSeconds);

  if (trim === null || clip === null) return [];
  const needed = trim + clip;

  if (typeof side.capture === 'string') measured?.add(side.capture);

  if (capture.duration + LENGTH_TOLERANCE >= needed) return [];

  return [
    {
      path,
      code: 'walkthrough_capture_too_short',
      message: `the capture lasts ${round(capture.duration)}s, and trim ${round(trim)}s + clipSeconds ${round(clip)}s needs ${round(needed)}s: its last ${round(needed - capture.duration)}s freeze on the last frame`,
      hint: 'Record a longer capture, or lower clipSeconds or trim.',
    },
  ];
}

function round(seconds: number): number {
  return Math.round(seconds * 100) / 100;
}

const PROBE_CONCURRENCY = 4;

// Each file once, however many sides name it, and at most PROBE_CONCURRENCY probes at a time.
function cachedProbe(probe: CaptureProbe): CaptureProbe {
  const answers = new Map<string, Promise<Size | null>>();
  const waiting: Array<() => void> = [];
  let running = 0;

  async function limited(file: string): Promise<Size | null> {
    if (running >= PROBE_CONCURRENCY) await new Promise<void>((resume) => waiting.push(resume));

    running++;

    try {
      return await probe(file);
    } finally {
      running--;
      waiting.shift()?.();
    }
  }

  return (file) => {
    if (!answers.has(file)) answers.set(file, limited(file));

    return answers.get(file) as Promise<Size | null>;
  };
}

async function viewportFindings(
  item: ViewportItem,
  at: string,
  declared: Size | null,
  probe: CaptureProbe,
  measured?: Set<string>
): Promise<CaptureFinding[]> {
  const sides = item.sides ?? [];
  const sizes = await Promise.all(
    sides.map((side) => (typeof side.capture === 'string' ? probe(side.capture) : Promise.resolve(null)))
  );
  // A capture with a size error gets no rect finding: the size is the one to fix, and its rects are read against it.
  const wrong = new Set<number>();
  const perSide = sides.flatMap((side, index) => {
    const size = sizes[index];
    const capture = `${at}.sides[${index}].capture`;

    if (!size) return typeof side.capture === 'string' ? [notProbed(capture, side.capture)] : [];

    const sizeFound = declared ? sizeFinding(capture, size, declared) : [];

    if (sizeFound.length > 0) wrong.add(index);

    return [
      ...sizeFound,
      ...lengthFinding(capture, item, side, size, measured),
      ...(sizeFound.length === 0 && isRect(side.highlight)
        ? rectFinding(`${at}.sides[${index}].highlight`, side.highlight, size)
        : []),
      ...(sizeFound.length === 0 ? closeUpFindings(`${at}.sides[${index}].closeUp`, side.closeUp, size) : []),
      ...(sizeFound.length === 0 ? redactFindings(`${at}.sides[${index}].redact`, side.redact, size) : []),
    ];
  });
  const probed = sizes.flatMap((size, index) => (size && !wrong.has(index) ? [size] : []));
  const rects: Array<[string, unknown]> = [
    [`${at}.zoom`, item.zoom],
    [`${at}.spotlight`, item.spotlight],
    ...stepFocusRects(item, at),
  ];
  const perViewport = rects.flatMap(([path, rect]) => {
    const outside = isRect(rect) ? probed.flatMap((size) => rectFinding(path, rect, size)) : [];

    return outside.slice(0, 1);
  });

  return [...perSide, ...perViewport];
}

// The focus of each step, by its path: a walkthrough points at a region of its capture during that step.
function stepFocusRects(item: ViewportItem, at: string): Array<[string, unknown]> {
  if (!Array.isArray(item.steps)) return [];

  return item.steps.map((step: unknown, index): [string, unknown] => [
    `${at}.steps[${index}].focus`,
    typeof step === 'object' && step !== null ? (step as Record<string, unknown>).focus : undefined,
  ]);
}

/**
 * The findings on the captures of the content's viewports: a capture that is not its declared size times one
 * factor is an error, and so is a redact or closeUp rect not fully inside it; any other rect past the capture is a warning. A capture that cannot be probed is not checked.
 * `measured` collects the walkthrough captures whose length was compared with their clip, short or not.
 */
export async function captureChecks(
  viewports: readonly ViewportItem[],
  declared: readonly ProjectViewport[],
  probe: CaptureProbe,
  measured?: Set<string>
): Promise<{ errors: CaptureFinding[]; warnings: CaptureFinding[] }> {
  const once = cachedProbe(probe);
  const found = (
    await Promise.all(
      viewports.map((item, index) =>
        viewportFindings(item, `viewports[${index}]`, declaredSize(item, declared), once, measured)
      )
    )
  ).flat();

  return {
    errors: found.filter((finding) => ERROR_CODES.includes(finding.code)),
    warnings: found.filter((finding) => !ERROR_CODES.includes(finding.code)),
  };
}

function isViewportList(value: unknown): value is ViewportItem[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null);
}

function projectViewports(project: Record<string, unknown> | undefined): ProjectViewport[] {
  const listed = project?.viewports;

  return Array.isArray(listed) ? (listed as ProjectViewport[]) : [];
}

/**
 * The capture findings of an evidence render or validation: nothing unless the template declares `viewports`.
 * The captures are the content's bound files, probed by the host; the sizes come from the content and the
 * project file.
 */
export async function templateCaptureChecks(
  template: unknown,
  inputs: { fields?: unknown; project?: Record<string, unknown> },
  probe: CaptureProbe,
  measured?: Set<string>
): Promise<{ errors: CaptureFinding[]; warnings: CaptureFinding[] }> {
  const viewports = (inputs.fields as { viewports?: unknown } | undefined)?.viewports;

  if (!declaresViewports(template) || !isViewportList(viewports)) return { errors: [], warnings: [] };

  return captureChecks(viewports, projectViewports(inputs.project), probe, measured);
}

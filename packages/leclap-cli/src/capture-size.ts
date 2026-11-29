import { declaresViewports } from './evidence-template.js';

// A capture is checked against the viewport it is filed under: the size its viewport declares (on the item, or by
// name in `leclap.config.json`) times one factor, and the rects drawn on it, which are in capture pixels.

export { declaresViewports };

export interface CaptureFinding {
  path: string;
  code: 'capture_size_mismatch' | 'evidence_rect_outside_capture';
  message: string;
  hint: string;
}

export type CaptureProbe = (file: string) => Promise<{ width: number; height: number } | null>;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Size {
  width: number;
  height: number;
}

interface ViewportSide {
  capture?: unknown;
  highlight?: unknown;
}

/** A `viewports[]` item of the content, as far as these checks read it. */
export interface ViewportItem {
  name?: unknown;
  width?: unknown;
  height?: unknown;
  zoom?: unknown;
  spotlight?: unknown;
  sides?: readonly ViewportSide[];
}

/** A `viewports[]` entry of `leclap.config.json`. */
export interface ProjectViewport {
  name: string;
  width: number;
  height: number;
}

const MAX_SCALE = 4;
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

// Each file once, however many sides name it.
function cachedProbe(probe: CaptureProbe): CaptureProbe {
  const answers = new Map<string, Promise<Size | null>>();

  return (file) => {
    if (!answers.has(file)) answers.set(file, probe(file));

    return answers.get(file) as Promise<Size | null>;
  };
}

async function viewportFindings(
  item: ViewportItem,
  at: string,
  declared: Size | null,
  probe: CaptureProbe
): Promise<CaptureFinding[]> {
  const sides = item.sides ?? [];
  const sizes = await Promise.all(
    sides.map((side) => (typeof side.capture === 'string' ? probe(side.capture) : Promise.resolve(null)))
  );
  const perSide = sides.flatMap((side, index) => {
    const size = sizes[index];

    if (!size) return [];

    return [
      ...(declared ? sizeFinding(`${at}.sides[${index}].capture`, size, declared) : []),
      ...(isRect(side.highlight) ? rectFinding(`${at}.sides[${index}].highlight`, side.highlight, size) : []),
    ];
  });
  const probed = sizes.filter((size): size is Size => size !== null);
  const perViewport = (['zoom', 'spotlight'] as const).flatMap((key) => {
    const rect = item[key];
    const outside = isRect(rect) ? probed.flatMap((size) => rectFinding(`${at}.${key}`, rect, size)) : [];

    return outside.slice(0, 1);
  });

  return [...perSide, ...perViewport];
}

/**
 * The findings on the captures of the content's viewports: a capture that is not its declared size times one
 * factor is an error, a rect past the capture is a warning. A capture that cannot be probed is not checked.
 */
export async function captureChecks(
  viewports: readonly ViewportItem[],
  declared: readonly ProjectViewport[],
  probe: CaptureProbe
): Promise<{ errors: CaptureFinding[]; warnings: CaptureFinding[] }> {
  const once = cachedProbe(probe);
  const found = (
    await Promise.all(
      viewports.map((item, index) => viewportFindings(item, `viewports[${index}]`, declaredSize(item, declared), once))
    )
  ).flat();

  return {
    errors: found.filter((finding) => finding.code === 'capture_size_mismatch'),
    warnings: found.filter((finding) => finding.code === 'evidence_rect_outside_capture'),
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
  probe: CaptureProbe
): Promise<{ errors: CaptureFinding[]; warnings: CaptureFinding[] }> {
  const viewports = (inputs.fields as { viewports?: unknown } | undefined)?.viewports;

  if (!declaresViewports(template) || !isViewportList(viewports)) return { errors: [], warnings: [] };

  return captureChecks(viewports, projectViewports(inputs.project), probe);
}

// One flow, recorded at the size of each viewport, for one side of a comparison: the engine's form of
// the former examples/evidence-ci recipe, without the content-file lines (see content.ts).
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { recordCursor, type CursorRecorder } from './cursor';
import { CaptureError } from './errors';
import { createRunGuard, type RunGuard } from './context-guard';
import { captureRect, redactMatches, type CaptureRect } from './rects';
import type { BrowserLike, CaptureSide, CaptureViewport, ContextLike, FlowContext, PageLike, VideoLike } from './types';

const NAME = /^[\w-]+$/;
const MAX_VIEWPORTS = 4;
const MIN_SIDE = 16;
const MAX_SIDE = 3840;
const DEFAULT_ACTION_TIMEOUT = 10_000;
// The tail of the capture: the last state stays on screen long enough to be seen.
const TAIL_MS = 1500;

export interface RecordEvidenceOptions {
  /** The caller launches and closes it. */
  browser: BrowserLike;
  side: CaptureSide;
  baseUrl: string;
  /** 1 to 4. */
  viewports: CaptureViewport[];
  flow: (ctx: FlowContext) => Promise<void>;
  /** Absolute. */
  rawDir: string;
  highlight?: string;
  redact?: string[];
  cursor?: boolean;
  /** Adds the context-level guard (schemes, popups, service workers) to the network layer of the launch. */
  allowHosts?: string[];
  /** Default 10000; also the navigation timeout. */
  actionTimeoutMs?: number;
  /** Aborts by closing the context: `capture_aborted`. */
  signal?: AbortSignal;
}

export interface RecordedSide {
  viewport: string;
  video: string;
  cursorFile?: string;
  highlight?: CaptureRect;
  redact: CaptureRect[];
  warnings: string[];
}

function validate(options: RecordEvidenceOptions): void {
  const { viewports, rawDir } = options;

  if (!path.isAbsolute(rawDir)) throw new Error(`rawDir must be an absolute path, got ${rawDir}`);

  if (viewports.length === 0 || viewports.length > MAX_VIEWPORTS) {
    throw new Error(`capture takes 1 to ${MAX_VIEWPORTS} viewports, got ${viewports.length}`);
  }

  for (const viewport of viewports) {
    // The name is a file name under rawDir: nothing that can climb out of it.
    if (!NAME.test(viewport.name)) {
      throw new CaptureError(
        'capture_name_invalid',
        `viewport name ${JSON.stringify(viewport.name)} must match [\\w-]+`
      );
    }

    for (const side of [viewport.width, viewport.height]) {
      if (!Number.isInteger(side) || side < MIN_SIDE || side > MAX_SIDE) {
        throw new Error(`viewport ${viewport.name} sides must be whole numbers from ${MIN_SIDE} to ${MAX_SIDE}`);
      }
    }
  }
}

interface Measured {
  highlight?: CaptureRect;
  redact: CaptureRect[];
  warnings: string[];
}

function sizeOf(viewport: CaptureViewport): { width: number; height: number } {
  return { width: viewport.width, height: viewport.height };
}

async function measure(page: PageLike, options: RecordEvidenceOptions, viewport: CaptureViewport): Promise<Measured> {
  const size = sizeOf(viewport);
  const { highlight, redact = [] } = options;
  // Playwright records at recordVideo.size, not at the device pixel ratio: the scale is 1.
  const box = highlight ? await page.locator(highlight).first().boundingBox() : null;

  if (highlight && !box) throw new Error(`${highlight} is not on screen at ${viewport.name}`);

  // Every node a selector matches, not only the first: a repeated card number is as private as the first one.
  const matches = await Promise.all(
    redact.map(async (selector) => ({
      selector,
      boxes: (await Promise.all((await page.locator(selector).all()).map((node) => node.boundingBox()))).filter(
        (found) => found !== null
      ),
    }))
  );
  const { rects, warnings } = redactMatches(matches, 1, size);

  return { highlight: box ? captureRect(box, 1) : undefined, redact: rects, warnings };
}

function assertNotAborted(options: RecordEvidenceOptions): void {
  if (options.signal?.aborted) throw new CaptureError('capture_aborted', 'the capture was aborted');
}

function noop(): void {
  // A close that fails has nothing left to close.
}

function refusedError(options: RecordEvidenceOptions, refused: string[]): CaptureError {
  const hosts = (options.allowHosts ?? []).join(', ');

  return new CaptureError('capture_host_refused', `the page reached for ${refused.join(', ')}, outside ${hosts}`);
}

function failure(error: unknown, options: RecordEvidenceOptions, refused: string[]): unknown {
  if (options.signal?.aborted) return new CaptureError('capture_aborted', 'the capture was aborted');

  if (error instanceof CaptureError) return error;

  if (refused.length > 0) return refusedError(options, refused);

  if (error instanceof Error && error.name === 'TimeoutError') {
    return new CaptureError('capture_timeout', error.message);
  }

  return error;
}

async function discard(recording: VideoLike | null): Promise<void> {
  const file = await recording?.path().catch(() => null);

  if (file) rmSync(file, { force: true });
}

interface Driven {
  cursor: CursorRecorder;
  measured: Measured;
}

async function drive(
  context: ContextLike,
  options: RecordEvidenceOptions,
  viewport: CaptureViewport,
  guard: RunGuard | null,
  held: { recording: VideoLike | null }
): Promise<Driven> {
  await guard?.install(context);

  const page = await context.newPage();

  held.recording = page.video();

  // Created with the page, when the screencast starts: the track's clock is the capture's.
  const cursor = recordCursor(page, { size: sizeOf(viewport) });

  await options.flow({ page, cursor, viewport, baseUrl: options.baseUrl });

  const measured = await measure(page, options, viewport);

  await page.waitForTimeout(TAIL_MS);

  // A page that swallowed the refused request still ends the run: what it reached for is not in the capture.
  if (guard && guard.refused().length > 0) throw refusedError(options, guard.refused());

  return { cursor, measured };
}

function openContext(options: RecordEvidenceOptions, viewport: CaptureViewport, guarded: boolean) {
  const size = sizeOf(viewport);

  return options.browser.newContext({
    viewport: size,
    recordVideo: { dir: options.rawDir, size },
    baseURL: options.baseUrl,
    ...(guarded ? { serviceWorkers: 'block' } : {}),
  });
}

async function recordViewport(
  options: RecordEvidenceOptions,
  viewport: CaptureViewport,
  guard: RunGuard | null
): Promise<RecordedSide> {
  // An abort between two viewports opens no further context.
  assertNotAborted(options);

  const context = await openContext(options, viewport, guard !== null);
  const held: { recording: VideoLike | null } = { recording: null };
  const timeout = options.actionTimeoutMs ?? DEFAULT_ACTION_TIMEOUT;

  function stop(): void {
    context.close().catch(noop);
  }

  options.signal?.addEventListener('abort', stop, { once: true });
  context.setDefaultTimeout(timeout);
  context.setDefaultNavigationTimeout(timeout);

  try {
    const { cursor, measured } = await drive(context, options, viewport, guard, held);

    await context.close();

    return finish(options, viewport, (await held.recording?.path()) ?? null, cursor, measured);
  } catch (error) {
    await context.close().catch(noop);
    // The half-recorded video of a failed run is not left in rawDir under its random name.
    await discard(held.recording);

    throw failure(error, options, guard?.refused() ?? []);
  } finally {
    options.signal?.removeEventListener('abort', stop);
  }
}

function finish(
  options: RecordEvidenceOptions,
  viewport: CaptureViewport,
  video: string | null,
  cursor: CursorRecorder,
  measured: Measured
): RecordedSide {
  const { rawDir, side } = options;
  const target = path.join(rawDir, `${viewport.name}-${side}.webm`);

  if (!video) throw new Error(`the browser recorded no video for ${viewport.name}`);

  renameSync(video, target);

  const recorded: RecordedSide = {
    viewport: viewport.name,
    video: target,
    redact: measured.redact,
    warnings: measured.warnings,
  };

  if (measured.highlight) recorded.highlight = measured.highlight;

  if (options.cursor) {
    recorded.cursorFile = path.join(rawDir, `${viewport.name}-${side}.cursor.json`);
    writeFileSync(recorded.cursorFile, `${JSON.stringify(cursor.track())}\n`);
  }

  return recorded;
}

/**
 * Records `flow` once per viewport, writing `<rawDir>/<viewport>-<side>.webm` (and the pointer track with `cursor`).
 * It opens no page for the flow: a flow file calls `page.goto('/')` itself. It reads and writes no content file:
 * `applyRecordedSides` does that with what this returns.
 */
export async function recordEvidence(options: RecordEvidenceOptions): Promise<RecordedSide[]> {
  validate(options);

  assertNotAborted(options);

  const guard = options.allowHosts ? createRunGuard(options.allowHosts, options.browser.guard) : null;

  mkdirSync(options.rawDir, { recursive: true });

  // One viewport after the other: they share the browser and, with a guard, its refusals.
  return options.viewports.reduce<Promise<RecordedSide[]>>(
    async (done, viewport) => [...(await done), await recordViewport(options, viewport, guard)],
    Promise.resolve([])
  );
}

import fs from 'node:fs/promises';
import path from 'node:path';

import { parseCursorTrack, type CursorTrack } from 'ffmpeg-video-composer';

import { assertWithinMediaDir } from './pathGuard.js';

// Where record_capture writes: `<output-dir>/captures/<captureId>/`. It is the one folder of the output dir a
// render may read besides the media dir. Nothing else under the output dir (renders, logs) becomes readable.

// 5000 events of about 50 bytes each, pretty-printed: a file past this is not a recording (as the CLI's reader).
const MAX_TRACK_BYTES = 2 * 1024 * 1024;

export function captureRootOf(outputDir: string): string {
  return path.join(outputDir, 'captures');
}

/**
 * The real capture root of an output dir, or null when there is none to read: it is not created here, and it must be a
 * real folder directly inside the output dir (a link out of it would turn the grant into a read of its target).
 */
export async function realCaptureRoot(outputDir: string): Promise<string | null> {
  const [root, output] = await Promise.all([
    fs.realpath(captureRootOf(outputDir)).catch(() => null),
    fs.realpath(outputDir).catch(() => null),
  ]);

  return root !== null && output !== null && path.dirname(root) === output ? root : null;
}

/** The realpath of `p` when it sits under the capture root, symlinks resolved; else a clear error. */
export async function assertWithinCaptureRoot(p: string, root: string): Promise<string> {
  try {
    return await assertWithinMediaDir(p, root);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    throw new Error(message.replace('the media directory', 'the capture directory'));
  }
}

/** The realpath of a clip under the media dir or, when given, the capture root. The media dir's refusal is reported. */
export async function resolveClipPath(p: string, mediaDir: string, captureRoot?: string): Promise<string> {
  try {
    return await assertWithinMediaDir(p, mediaDir);
  } catch (error) {
    if (!captureRoot) throw error;

    return assertWithinCaptureRoot(p, captureRoot).catch(() => {
      throw error;
    });
  }
}

function* stringLeaves(value: unknown): Generator<string> {
  if (typeof value === 'string') yield value;

  if (Array.isArray(value)) for (const item of value) yield* stringLeaves(item);

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const item of Object.values(value)) yield* stringLeaves(item);
  }
}

function lexicallyInside(file: string, root: string): boolean {
  const relative = path.relative(root, path.resolve(file));

  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** A capture file a field names: the path as written (what the engine looks the clip up by) and its real path. */
export interface CapturedFile {
  written: string;
  real: string;
}

/**
 * The files of the capture root a render's field values name (an absolute path under it, as `record_capture` returns):
 * each resolved through symlinks and kept inside the root, so the engine may read them by exact path. A value that
 * names a file there but resolves outside it refuses the render. Values outside the root are not captures: untouched.
 */
export async function capturedFiles(fields: unknown, root: string, alias?: string): Promise<CapturedFile[]> {
  // `root` is the real root: record_capture returns real paths. `alias` is the root as the output dir is written.
  function inside(value: string): boolean {
    return lexicallyInside(value, root) || (alias !== undefined && lexicallyInside(value, alias));
  }

  const named = [...new Set([...stringLeaves(fields)].filter((value) => path.isAbsolute(value) && inside(value)))];

  return Promise.all(named.map(async (written) => ({ written, real: await assertWithinCaptureRoot(written, root) })));
}

type ReadTrack = { name: string; track: CursorTrack } | { name: string; error: string };

async function readTrack(name: string, file: string, root: string): Promise<ReadTrack> {
  try {
    const real = await assertWithinCaptureRoot(file, root);
    const stats = await fs.stat(real);

    if (!stats.isFile()) return { name, error: `${file} is not a regular file` };

    if (stats.size > MAX_TRACK_BYTES) return { name, error: `${file} is too large to be a pointer track` };

    const parsed = parseCursorTrack(JSON.parse(await fs.readFile(real, 'utf8')));

    return 'track' in parsed ? { name, track: parsed.track } : { name, error: `${file}: ${parsed.problem}` };
  } catch (error) {
    if (error instanceof SyntaxError) return { name, error: `${file} is not JSON` };

    return { name, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The pointer tracks `cursorTracks` names (a name a template's `cursor.track` holds, to a `.cursor.json` under the
 * capture root), read and parsed. The first one that cannot be read refuses the render, naming it.
 */
export async function loadCursorTracks(
  named: Record<string, string>,
  root: string
): Promise<{ ok: true; tracks: Record<string, CursorTrack> } | { ok: false; message: string }> {
  const read = await Promise.all(Object.entries(named).map(([name, file]) => readTrack(name, file, root)));
  const failed = read.find((entry): entry is { name: string; error: string } => 'error' in entry);

  if (failed) return { ok: false, message: `cursorTracks "${failed.name}": ${failed.error}` };

  return {
    ok: true,
    tracks: Object.fromEntries(read.flatMap((entry) => ('track' in entry ? [[entry.name, entry.track]] : []))),
  };
}

/**
 * What the recorded captures bring to a render: the clip files its fields name under the capture root, and the pointer
 * tracks `cursorTracks` names there. Without a capture root (capture off, or no real folder) nothing is granted, and a
 * non-empty `cursorTracks` is refused. Anything outside the root, or resolving outside it, is refused.
 */
export async function captureInputs(
  args: { fields?: unknown; cursorTracks?: Record<string, string> },
  root: string | null,
  outputDir: string
): Promise<
  { ok: true; captures: CapturedFile[]; cursorTracks: Record<string, CursorTrack> } | { ok: false; message: string }
> {
  const named = args.cursorTracks ?? {};

  if (root === null && Object.keys(named).length === 0) return { ok: true, captures: [], cursorTracks: {} };

  if (root === null) {
    return {
      ok: false,
      message: 'cursorTracks reads files recorded by record_capture: it needs --allow-capture and a captures folder.',
    };
  }

  try {
    const captures = await capturedFiles(args.fields, root, captureRootOf(outputDir));
    const tracks = await loadCursorTracks(named, root);

    return tracks.ok ? { ok: true, captures, cursorTracks: tracks.tracks } : tracks;
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

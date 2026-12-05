import fs from 'node:fs/promises';
import path from 'node:path';
import { parseCursorTrack, type CursorTrack } from 'ffmpeg-video-composer';

// The pointer track a walkthrough or compare side names (`viewports[].sides[].cursor`) is a JSON file the capture recipe
// wrote next to the capture. The engine never opens a path the template names: the CLI reads the file, from inside
// the project only, like a capture (R19), and hands the engine the parsed track under the very string the content
// wrote (ProjectConfig.cursorTracks), which is what the walkthrough layout's `cursor.track` (a compare pane's
// `panes[i].cursor.track`) holds once expanded.

export interface CursorTrackRefusal {
  path: string;
  code: 'cursor_track_unreadable';
  message: string;
}

// 5000 events of about 50 bytes each, pretty-printed: a file past this is not a recording.
const MAX_BYTES = 2 * 1024 * 1024;

interface Named {
  path: string;
  value: string;
  file: string;
  /** The side's capture, as the content wrote it (absolute once the content loader found it). */
  capture?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

// Whether the content or the project file's house look turns the cursor off for every viewport (the content wins).
function houseHidden(fields: Record<string, unknown>, project: unknown): boolean {
  const own = isRecord(fields.cursor) ? fields.cursor.visible : undefined;

  if (typeof own === 'boolean') return !own;

  const evidence = isRecord(project) && isRecord(project.evidence) ? project.evidence : undefined;
  const house = evidence && isRecord(evidence.cursor) ? evidence.cursor.visible : undefined;

  return house === false;
}

// Whether a viewport shows its cursor: never with skin none or visible off; with visible on, even when the house look
// hides it; otherwise as the house look says.
function viewportShown(item: unknown, houseOff: boolean): boolean {
  const own = isRecord(item) && isRecord(item.cursor) ? item.cursor : {};

  if (own.skin === 'none' || own.visible === 'off') return false;

  return own.visible === 'on' || !houseOff;
}

// Every shown side's cursor string, with where it sits in the content. A relative path is read against `base`. A side
// whose cursor is hidden (the house look off and its viewport not switching it on, or its viewport's skin none or
// visible off) names no track: nothing is read for it.
function namedTracks(fields: unknown, base: string, project?: unknown): Named[] {
  if (!isRecord(fields)) return [];

  const houseOff = houseHidden(fields, project);

  return list(fields.viewports).flatMap((item, index) =>
    list(isRecord(item) && viewportShown(item, houseOff) ? item.sides : undefined).flatMap((side, sideIndex) => {
      const value = isRecord(side) ? side.cursor : undefined;

      if (typeof value !== 'string' || value === '') return [];

      const capture = isRecord(side) && typeof side.capture === 'string' ? side.capture : undefined;

      return [
        {
          path: `viewports[${index}].sides[${sideIndex}].cursor`,
          value,
          file: path.resolve(base, value),
          ...(capture && { capture: path.resolve(base, capture) }),
        },
      ];
    })
  );
}

function inside(root: string, file: string): boolean {
  const relative = path.relative(root, file);

  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

type Read = { track: CursorTrack } | { problem: string };

/** The project root as given, for the path as written; and its real path, for the file's real path. */
export interface Roots {
  given: string;
  real: string;
}

export async function projectRoots(root: string): Promise<Roots> {
  return { given: path.resolve(root), real: await fs.realpath(root).catch(() => path.resolve(root)) };
}

/**
 * The real path of `file` when it is inside the project, as written and as resolved (through a link or not); else the
 * one message a missing file and an outside one share, so whether a file exists outside the project is never said.
 */
export async function realInside(file: string, roots: Roots): Promise<{ real: string } | { problem: string }> {
  const absent = { problem: `${file} does not exist inside the project (${roots.given})` };

  if (!inside(roots.given, file) && !inside(roots.real, file)) return absent;

  const real = await fs.realpath(file).catch(() => null);

  return real === null || !inside(roots.real, real) ? absent : { real };
}

async function readTrack(file: string, roots: Roots): Promise<Read> {
  const found = await realInside(file, roots);

  if ('problem' in found) return found;

  const real = found.real;
  const stats = await fs.stat(real);

  if (!stats.isFile()) return { problem: `${file} is not a regular file` };

  if (stats.size > MAX_BYTES) return { problem: `${file} is too large to be a pointer track (${stats.size} bytes)` };

  try {
    const parsed = parseCursorTrack(JSON.parse(await fs.readFile(real, 'utf8')));

    return 'track' in parsed ? parsed : { problem: `${file}: ${parsed.problem}` };
  } catch {
    return { problem: `${file} is not JSON` };
  }
}

/**
 * The tracks the content's sides name (a walkthrough's one, a compare's two), read and parsed, keyed by the string the content wrote; and
 * why each one that could not be read was refused. `root` is the project root, `base` the content file's folder.
 * A side whose cursor is hidden (`cursor.visible: false` in the content or the project file's `evidence` block unless
 * its viewport says `cursor.visible: "on"`, or its viewport's `cursor.skin: "none"` or `cursor.visible: "off"`) is skipped. `project` is the project file's values.
 */
export async function loadCursorTracks(
  fields: unknown,
  root: string,
  base: string,
  project?: unknown
): Promise<{ tracks: Record<string, CursorTrack>; refusals: CursorTrackRefusal[] }> {
  const named = namedTracks(fields, base, project);

  if (named.length === 0) return { tracks: {}, refusals: [] };

  const roots = await projectRoots(root);
  const read = await Promise.all(named.map(async (entry) => ({ entry, read: await readTrack(entry.file, roots) })));

  return {
    tracks: Object.fromEntries(read.flatMap(({ entry, read: r }) => ('track' in r ? [[entry.value, r.track]] : []))),
    refusals: read.flatMap(({ entry, read: r }) =>
      'problem' in r ? [{ path: entry.path, code: 'cursor_track_unreadable' as const, message: r.problem }] : []
    ),
  };
}

/** Why each track the content names cannot be read: what `leclap validate` reports. */
export async function cursorTrackRefusals(
  fields: unknown,
  root: string,
  base: string,
  project?: unknown
): Promise<CursorTrackRefusal[]> {
  return (await loadCursorTracks(fields, root, base, project)).refusals;
}

export interface CursorSizeFinding {
  path: string;
  code: 'cursor_track_size_mismatch';
  message: string;
  hint: string;
}

// The pointer is mapped from track pixels to capture pixels one to one: an encoder's rounding to even is the only
// slack, the same tolerance the walkthrough layout gives before it refuses the track.
const ROUNDING = 2;

/**
 * Each readable track recorded at another size than its side's capture, as probed: the render would refuse it
 * (`cursor_track_size_mismatch`). A capture that cannot be probed is not checked.
 */
export async function cursorSizeFindings(
  fields: unknown,
  root: string,
  base: string,
  probe: (file: string) => Promise<{ width: number; height: number } | null>,
  project?: unknown
): Promise<CursorSizeFinding[]> {
  const { tracks } = await loadCursorTracks(fields, root, base, project);
  const found = await Promise.all(
    namedTracks(fields, base, project).map(async (entry) => {
      const track: CursorTrack | undefined = Object.hasOwn(tracks, entry.value) ? tracks[entry.value] : undefined;
      const size = track && entry.capture ? await probe(entry.capture) : null;

      if (!track || !size) return [];

      const [width, height] = track.size;

      if (Math.abs(width - size.width) <= ROUNDING && Math.abs(height - size.height) <= ROUNDING) return [];

      return [
        {
          path: entry.path,
          code: 'cursor_track_size_mismatch' as const,
          message: `the track was recorded at ${width}x${height}, the capture is ${size.width}x${size.height}`,
          hint: 'Record the track in capture pixels, at the size the capture is recorded (CSS pixels times the device pixel ratio).',
        },
      ];
    })
  );

  return found.flat();
}

// Whether a viewport sets a built-in skin of its own (or none), over the content's or the house skin.
function ownSkin(item: unknown): boolean {
  const skin = isRecord(item) && isRecord(item.cursor) ? item.cursor.skin : undefined;

  return typeof skin === 'string' && skin !== '';
}

/**
 * Whether a shown viewport draws the content's or the house skin: one of its shown sides names a pointer track and it
 * sets no built-in skin of its own. Only then is a cursor image the skin names read.
 */
export function drawsHouseSkin(fields: unknown, base: string, project?: unknown): boolean {
  if (!isRecord(fields)) return false;

  return list(fields.viewports).some(
    (item) => !ownSkin(item) && namedTracks({ ...fields, viewports: [item] }, base, project).length > 0
  );
}

/** Whether a shown side of the content names a pointer track: only then is a cursor drawn at all. */
export function namesCursorTracks(fields: unknown, base: string, project?: unknown): boolean {
  return namedTracks(fields, base, project).length > 0;
}

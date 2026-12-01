// The `.cube` text a lut3d spec stages (presets/lut-spec.ts): a generated preset LUT, optionally blended
// toward identity, or a user `.cube` read through the platform filesystem, validated and re-serialised
// at its strength. Deterministic — the same spec and source bytes always stage the same file.

import { blendTowardIdentity, CubeParseError, parseCube, serializeCube } from '@/core/footage/lut-cube';
import type AbstractFilesystem from '@/platform/filesystem/AbstractFilesystem';
import type AbstractLogger from '@/platform/logging/AbstractLogger';
import { cubeFor } from './lut-library';
import { parseLutValue } from './lut-spec';

/** Reads a user LUT's text from its (variable-mapped) URL or path. */
export type LutSourceReader = (url: string) => Promise<string>;

function userCube(url: string, text: string, strength: number): string {
  try {
    return serializeCube(blendTowardIdentity(parseCube(text), strength), `LeClap user LUT @ ${strength}`);
  } catch (error) {
    const reason = error instanceof CubeParseError ? `${error.message} (${error.code})` : String(error);

    throw new Error(`grade.lut "${url}" is not a valid 3D .cube: ${reason}`, { cause: error });
  }
}

/** The `.cube` text for a lut3d filter value, or null for an unknown preset name. */
export async function lutCubeText(value: string, readSource: LutSourceReader): Promise<string | null> {
  const spec = parseLutValue(value);

  if (spec.kind === 'preset') return cubeFor(spec.name, undefined, spec.strength);

  return userCube(spec.url, await readSource(spec.url), spec.strength);
}

/** The bytes of a lut3d spec's `.cube`, or null for an unknown preset name. */
export async function lutCubeBytes(value: string, readSource: LutSourceReader): Promise<Uint8Array | null> {
  const cube = await lutCubeText(value, readSource);

  return cube ? new TextEncoder().encode(cube) : null;
}

// Per-process counter: a compile path never reads the clock or Math.random (tests/determinism-purity.test.ts).
let partialCounter = 0;

/**
 * Writes to a unique name beside the target, then renames it into place: a concurrent render sharing the build
 * dir, or one killed mid-write, never leaves FFmpeg a half-written staged file.
 */
export async function writeAtomically(
  filesystem: Pick<AbstractFilesystem, 'writeFile' | 'move'>,
  targetPath: string,
  bytes: Uint8Array
): Promise<void> {
  const partial = `${targetPath}.${(partialCounter += 1)}.partial`;

  await filesystem.writeFile(partial, bytes);
  await filesystem.move(partial, targetPath);
}

/**
 * Stages a user `.cube` at `targetPath`. The source is read and validated on every call, even when a copy is
 * already staged: an unreadable or malformed source must fail the section, and an edited source must replace the
 * staged copy (the file name follows the URL, not the content, because the filter graph is built before staging).
 * Only an identical copy is left alone.
 */
export async function stageUserLut(
  filesystem: Pick<AbstractFilesystem, 'stat' | 'read' | 'unlink' | 'writeFile' | 'move'>,
  spec: string,
  targetPath: string,
  readSource: LutSourceReader
): Promise<'cached' | 'staged'> {
  const cube = (await lutCubeText(spec, readSource)) as string;
  const exists = await filesystem.stat(targetPath);

  if (exists && (await filesystem.read(targetPath)) === cube) return 'cached';

  // expo-file-system's moveAsync refuses an existing destination: clear the stale copy first.
  if (exists) await filesystem.unlink(targetPath);

  await writeAtomically(filesystem, targetPath, new TextEncoder().encode(cube));

  return 'staged';
}

// Stages a generated build-FS asset (a LUT, a panel, a sprite): produced once, written atomically, skipped when
// already there. The same file asked for at once (a ring staged by four graphics) shares one job, and a job that
// fails leaves nothing pending, so the next compile starts clean.
export interface GeneratedFile {
  section: string | undefined;
  targetPath: string;
  name: string;
  label: string;
  produce: () => Uint8Array | null | Promise<Uint8Array | null>;
}

async function stage(
  fs: AbstractFilesystem,
  logger: Pick<AbstractLogger, 'info'>,
  file: GeneratedFile
): Promise<boolean> {
  const { section, targetPath, name, label } = file;

  if (await fs.stat(targetPath)) {
    logger.info(`[${section}][${label}] cached ${name}`);

    return true;
  }

  const bytes = await file.produce();

  if (!bytes) return false;

  await writeAtomically(fs, targetPath, bytes);
  logger.info(`[${section}][${label}] staged ${name}`);

  return true;
}

/** True when the file is there (cached or staged), false when `produce` had nothing to write. */
export async function stageGeneratedFile(
  running: Map<string, Promise<boolean>>,
  fs: AbstractFilesystem,
  logger: Pick<AbstractLogger, 'info'>,
  file: GeneratedFile
): Promise<boolean> {
  const shared = running.get(file.targetPath);

  if (shared) return shared;

  const job = stage(fs, logger, file);

  running.set(file.targetPath, job);

  try {
    return await job;
  } finally {
    running.delete(file.targetPath);
  }
}

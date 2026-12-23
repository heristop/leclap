// The picture behind an evidence video (`evidence.theme.backdrop`), checked before a render whichever file names it: a
// still picture under the assets directory (bound-media.ts holds the check), then the text drawn on it has to read.

import { backdropContrast, evidenceBackdrop, extractStyleFrames, type BackdropFinding } from 'ffmpeg-video-composer';
import { checkedBackdrop, withBackdropPath, type BackdropPlace, type MediaRefusal } from './bound-media.js';

interface Inputs {
  fields?: Record<string, unknown>;
  project?: Record<string, unknown>;
}

export interface BackdropChecks {
  errors: MediaRefusal[];
  warnings: BackdropFinding[];
}

interface Decoded {
  data: ArrayLike<number>;
}

/** The first frame of a picture as packed rgb24. */
export type PictureReader = (file: string) => Promise<Decoded | null>;

async function readPicture(file: string): Promise<Decoded | null> {
  const { frames } = await extractStyleFrames(file);

  return frames[0] ?? null;
}

// A url is the engine's to fetch, behind its own guard; every other string is a path, and is checked.
function localBackdrop(template: unknown, inputs: Inputs) {
  const backdrop = evidenceBackdrop(template, inputs);

  return backdrop && !/^https?:\/\//i.test(backdrop.file) ? backdrop : null;
}

/** Why the backdrop is refused, or the text colours that do not read on it. A refused file is never decoded. */
export async function backdropChecks(
  template: unknown,
  inputs: Inputs,
  place: BackdropPlace,
  read: PictureReader = readPicture
): Promise<BackdropChecks> {
  const backdrop = localBackdrop(template, inputs);

  if (!backdrop) return { errors: [], warnings: [] };

  const checked = await checkedBackdrop(backdrop.file, place);

  if ('refusal' in checked) return { errors: [checked.refusal], warnings: [] };

  const picture = await read(checked.real);

  return { errors: [], warnings: picture ? backdropContrast(backdrop, picture) : [] };
}

/** The config holding the checked real path of the backdrop, and that file to trust; throws why it was refused. */
export async function backdropInput<T extends { fields?: unknown; project?: unknown }>(
  config: T,
  template: unknown,
  place: BackdropPlace
): Promise<{ config: T; files: string[] }> {
  const backdrop = localBackdrop(template, config as Inputs);

  if (!backdrop) return { config, files: [] };

  const checked = await checkedBackdrop(backdrop.file, place);

  if ('refusal' in checked) throw new Error(`${checked.refusal.path}: ${checked.refusal.message}`);

  return { config: withBackdropPath(config, checked.real), files: [checked.real] };
}

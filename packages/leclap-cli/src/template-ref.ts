import fs from 'node:fs/promises';
import path from 'node:path';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';
import { getSample, listSamples } from 'ffmpeg-video-composer/samples';

// The template a command is given: a file, or the id of a packaged template (`leclap render evidence`). A file
// that exists always wins, so a project can keep its own `evidence` next to its content; a packaged template
// comes with its partials embedded and has no directory of its own.

export interface TemplateRef {
  template: TemplateDescriptor;
  /** The absolute path of the file, when the ref named one. */
  path?: string;
  /** The packaged id, when the ref named one. */
  id?: string;
}

/** The description of the template positional, shared by the commands that take one. */
export const TEMPLATE_ARG_DESCRIPTION = 'A template JSON file, or the id of a packaged template (leclap samples list)';

const NOT_A_FILE = new Set(['ENOENT', 'EISDIR', 'ENOTDIR']);

// The text of the file, or null when the path names no file.
async function readFile(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    if (NOT_A_FILE.has((error as { code?: string }).code ?? '')) return null;

    throw error;
  }
}

function parseTemplate(ref: string, text: string): TemplateDescriptor {
  try {
    return JSON.parse(text) as TemplateDescriptor;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    throw new Error(`${ref} is not valid JSON (${reason})`);
  }
}

function isPackaged(id: string): boolean {
  return listSamples().some((sample) => sample.id === id);
}

/** The template `ref` names: an existing file first, else a packaged template id. */
export async function resolveTemplateRef(ref: string, cwd: string): Promise<TemplateRef> {
  const file = path.resolve(cwd, ref);
  const text = await readFile(file);

  if (text !== null) return { template: parseTemplate(ref, text), path: file };

  if (isPackaged(ref)) return { template: getSample(ref).template, id: ref };

  throw new Error(`Template not found: ${ref} (not a file, not a packaged template; see leclap samples list)`);
}

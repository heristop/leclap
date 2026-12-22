// What `init --evidence --save-dev` writes into the repository besides the skill: the devDependencies of
// `package.json` and, on pnpm, the build approval of `pnpm-workspace.yaml`. Both are read and edited before anything is
// written, so a file that cannot be edited stops the run with nothing on disk.
import fs from 'node:fs/promises';
import path from 'node:path';
import { addDevDependencies, type DependencyEdit } from './package-dependency.js';
import { setAllowBuild, type WorkspaceEdit } from './pnpm-workspace.js';
import type { PackageManager } from './starter-project.js';

/**
 * The `playwright-core` added next to the CLI when the project has no Playwright. It is the version `ffmpeg-video-composer`
 * (the engine behind `leclap capture`) develops and tests its capture code against, inside the `>=1.49` peer range;
 * a test keeps it equal to that devDependency.
 */
export const PLAYWRIGHT_CORE_VERSION = '1.65.1';
const WORKSPACE_FILE = 'pnpm-workspace.yaml';

export interface InstallPlan {
  manifest: DependencyEdit;
  workspace?: { edit: WorkspaceEdit; created: boolean };
}

export interface InstallResult {
  /** Dependencies written to, and kept in, `package.json`. */
  dependencies: { added: string[]; kept: string[] };
  /** The `ffmpeg-static` build entry of `pnpm-workspace.yaml`; absent unless pnpm got the CLI as a dependency. */
  workspace?: { created: boolean; status: WorkspaceEdit['status'] };
}

async function readIfPresent(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;

    throw error;
  }
}

// pnpm 11 fails the install on a dependency build script nobody approved, and `ffmpeg-static` is one of the engine's.
// `false` approves nothing and says so: the skill already requires an FFmpeg with libwebp on PATH, so the 70 MB
// download would be wasted in every CI install. Only pnpm 11 and later read `allowBuilds`.
async function planWorkspace(dir: string) {
  const existing = await readIfPresent(path.join(dir, WORKSPACE_FILE));

  return { edit: setAllowBuild(existing ?? undefined, 'ffmpeg-static', false), created: existing === null };
}

export async function planInstall(
  dir: string,
  version: string,
  playwright: boolean,
  packageManager?: PackageManager
): Promise<InstallPlan> {
  const manifest = addDevDependencies(await fs.readFile(path.join(dir, 'package.json'), 'utf8'), {
    '@leclap/cli': version,
    ...(playwright ? {} : { 'playwright-core': PLAYWRIGHT_CORE_VERSION }),
  });

  if (!manifest.added.includes('@leclap/cli') || packageManager !== 'pnpm') return { manifest };

  return { manifest, workspace: await planWorkspace(dir) };
}

export async function applyInstall(dir: string, { manifest, workspace }: InstallPlan): Promise<InstallResult> {
  if (manifest.added.length > 0) await fs.writeFile(path.join(dir, 'package.json'), manifest.text);

  if (workspace?.edit.status === 'added') await fs.writeFile(path.join(dir, WORKSPACE_FILE), workspace.edit.text);

  return {
    dependencies: { added: manifest.added, kept: manifest.kept },
    ...(workspace ? { workspace: { created: workspace.created, status: workspace.edit.status } } : {}),
  };
}

import { defineCommand } from 'citty';
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { compareSnapshots, resolveStyleFfmpeg, type TemplateDescriptor } from 'ffmpeg-video-composer';
import { setEngineLogLevel } from '../log.js';
import { atValues } from '../snapshot-args.js';
import { loadProjectTemplate, type ProjectTemplate } from '../project-template.js';
import { contentBase } from '../content-file.js';
import { bindChecked, type BindPlace } from '../render-args.js';
import { emit, emitFailure, projectFlags, renderOptions, snapshotArgs } from './snapshot.js';

// `leclap compare a.json b.json --at 3`: render every template and tile the same moment of each into one
// labelled grid (`<out>/compare-grid.png`), each frame also saved on its own.

/** A short, unique grid label per template: its file name, numbered when two share one. */
export function variantLabels(files: readonly string[]): string[] {
  const names = files.map((file) => path.basename(file, path.extname(file)));

  return names.map((name, i) =>
    names.indexOf(name) === i && names.lastIndexOf(name) === i ? name : `${name}-${i + 1}`
  );
}

/** ffmpeg args grabbing the reference's frame at `at` seconds, as wide as a compare tile. */
export function referenceFrameArgs(clip: string, at: number, out: string, width: number): string[] {
  return ['-v', 'error', '-y', '-ss', String(at), '-i', clip, '-frames:v', '1', '-vf', `scale=${width}:-2`, out];
}

/** Where the reference tile is saved: named like the variant tiles (`compare-<n>-<label>.png`). */
export function referenceTilePath(outDir: string): string {
  return path.join(outDir, 'compare-reference.png');
}

// ffmpeg's last stderr line, without the input path it opens with: "Invalid data found when processing input".
function shortReason(error: unknown, clip: string): string {
  const stderr = (error as { stderr?: Buffer | string }).stderr?.toString() ?? '';
  const last = stderr.trim().split('\n').at(-1)?.trim() ?? '';
  const fallback = error instanceof Error ? error.message : String(error);
  const line = last.length > 0 ? last : fallback;

  return line.replaceAll(`${clip}: `, '').replaceAll(clip, path.basename(clip));
}

/** Decode one frame of the reference before any render, so a clip that is not a video fails fast. */
export async function assertReadableReference(clip: string): Promise<void> {
  try {
    execFileSync(await resolveStyleFfmpeg(), ['-v', 'error', '-i', clip, '-frames:v', '1', '-f', 'null', '-'], {
      stdio: 'pipe',
    });
  } catch (error) {
    throw new Error(`Reference could not be read: ${shortReason(error, clip)}`, { cause: error });
  }
}

/** The reference's frame at the compared second, saved in `outDir`; fails when the clip ends before it. */
async function grabReference(clip: string, at: number, outDir: string, width: number) {
  const out = referenceTilePath(outDir);

  rmSync(out, { force: true });
  execFileSync(await resolveStyleFfmpeg(), referenceFrameArgs(clip, at, out, width), { stdio: 'pipe' });

  if (!existsSync(out)) throw new Error(`Reference has no frame at ${at.toFixed(2)}s: pick an earlier --at`);

  return { path: out, label: 'reference' };
}

/** A grid needs two tiles: two templates, or one template and the reference clip. */
export function assertTileCount(templates: number, hasReference: boolean): void {
  if (templates + (hasReference ? 1 : 0) >= 2) return;

  throw new Error('compare needs at least two templates, or one template and --reference');
}

/** Load every template to compare with the project as render reads it, labelled for the grid. */
export async function loadVariants(files: readonly string[], config?: string, hasReference = false, flags = {}) {
  assertTileCount(files.length, hasReference);

  const labels = variantLabels(files);

  return Promise.all(
    files.map(async (file, i) => {
      const project = await loadProjectTemplate(file, flags, { cwd: process.cwd(), config });

      return { label: labels[i], descriptor: project.template, project };
    })
  );
}

// One set of render options serves every variant: the font dirs of all of them, the first one's project values.
function sharedProject(projects: ProjectTemplate[]): Pick<ProjectTemplate, 'flags' | 'fontDirs'> {
  return { flags: projects[0].flags, fontDirs: [...new Set(projects.flatMap((project) => project.fontDirs))] };
}

/** The options with every capture the content names checked and bound, for each variant (as render does). */
async function boundOptions<T extends { fields?: unknown }>(
  options: T,
  descriptors: TemplateDescriptor[],
  place: BindPlace
): Promise<T> {
  return descriptors.reduce<Promise<T>>(
    async (bound, descriptor) => bindChecked(await bound, descriptor, place),
    Promise.resolve(options)
  );
}

/** The `lead` hook grabbing the reference's frame at the compared second; checks the clip before any render. */
async function referenceLead(arg: string | undefined, outDir: string) {
  if (arg === undefined) return null;

  const reference = path.resolve(arg);

  if (!existsSync(reference)) throw new Error(`Reference not found: ${arg}`);

  await assertReadableReference(reference);

  // `--at` may be a time reference ("intro.end"): the engine resolves it on the first template and hands
  // the numeric second to `lead`, so the reference frame is grabbed at the same moment.
  return (time: number, width: number) => grabReference(reference, time, outDir, width);
}

export const compare = defineCommand({
  meta: { name: 'compare', description: 'Render several templates and tile the same moment of each in one grid' },
  args: {
    template: snapshotArgs.template,
    at: { type: 'string', description: 'The moment: seconds or a time reference (default 0)' },
    cols: { type: 'string', description: 'Grid columns (default: square-ish)' },
    reference: { type: 'string', description: 'A reference clip: its frame at --at becomes the first tile' },
    safe: snapshotArgs.safe,
    zoom: snapshotArgs.zoom,
    out: snapshotArgs.out,
    field: snapshotArgs.field,
    content: snapshotArgs.content,
    config: snapshotArgs.config,
    locale: snapshotArgs.locale,
    assets: snapshotArgs.assets,
    cache: snapshotArgs.cache,
    format: snapshotArgs.format,
    json: snapshotArgs.json,
  },
  async run({ args, rawArgs }) {
    setEngineLogLevel('silent');

    try {
      const loaded = await loadVariants(
        [args.template, ...args._.filter((value) => value !== args.template)],
        args.config,
        args.reference !== undefined,
        projectFlags(args)
      );
      const projects = loaded.map((variant) => variant.project);
      const variants = loaded.map(({ label, descriptor }) => ({ label, descriptor }));
      const cols = args.cols === undefined ? undefined : Number(args.cols);
      const options = await boundOptions(
        { ...(await renderOptions(args, rawArgs, sharedProject(projects))), at: atValues(rawArgs, args.at).at(0) ?? 0 },
        variants.map((variant) => variant.descriptor),
        { root: projects[0].root, base: contentBase(args.content, process.cwd()) }
      );
      const lead = await referenceLead(args.reference, options.outDir);

      emit(await compareSnapshots(variants, { ...options, ...(cols && { cols }), ...(lead && { lead }) }), args.json);
    } catch (error) {
      emitFailure(error, args.json);
    }
  },
});

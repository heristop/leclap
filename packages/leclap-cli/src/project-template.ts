import type { TemplateDescriptor } from 'ffmpeg-video-composer';
import { projectRoot, withProjectFile, type ProjectFileOptions } from './project-file.js';
import { fontDirsFor, withTemplateFlags, type RenderFlags } from './render-args.js';
import { resolveTemplateRef, type TemplateRef } from './template-ref.js';

export { CONFIG_ARG } from './project-file.js';

// The one way every command reads a template and its project: a file or a packaged id, the project file's
// defaults under the flags, the font dirs a render reads `global.fonts` from, and the brand theme merged in.
// render (each pass and each format), resolve, validate, snapshot, compare and timeline all go through it, so
// none of them sees less than render.

export interface ProjectTemplate {
  ref: TemplateRef;
  /** The template as render compiles it: `--orientation`/`--aspect`/`--resolution`, then the brand theme. */
  template: TemplateDescriptor;
  /** The flags with the project file's defaults (locale, assets, fonts, `{{ project.* }}`) filled in. */
  flags: RenderFlags;
  /** The template's own directory, then the project's and `--fonts` dirs. */
  fontDirs: string[];
  /** The folder of leclap.config.json, else the working directory. */
  root: string;
}

export interface ProjectTemplateOptions {
  cwd: string;
  /** `--config`. */
  config?: string;
  /** Apply the project file's `ffmpeg` (default true; validate never does). */
  ffmpeg?: ProjectFileOptions['ffmpeg'];
  /** The template `ref` already names, when the command resolved it first (to report a miss early). */
  found?: TemplateRef;
}

/** The template `ref` names, read with the project as `leclap render` reads it. */
export async function loadProjectTemplate(
  ref: string,
  passed: RenderFlags,
  options: ProjectTemplateOptions
): Promise<ProjectTemplate> {
  const { cwd, config } = options;
  const found = options.found ?? (await resolveTemplateRef(ref, cwd));
  // A packaged template has no directory of its own: the project's fonts come first instead of yielding to --fonts.
  const flags = await withProjectFile(passed, cwd, config, {
    ...(options.ffmpeg !== undefined && { ffmpeg: options.ffmpeg }),
    appendFonts: found.id !== undefined,
  });

  return {
    ref: found,
    template: withTemplateFlags(found.template, flags),
    flags,
    fontDirs: fontDirsFor(cwd, found.path, flags.fonts),
    root: projectRoot(cwd, config),
  };
}

export interface RenderTemplate extends ProjectTemplate {
  /** The template a pass compiles: the one read here (a watch pass reads the template and the project again). */
  load: () => Promise<TemplateDescriptor>;
}

/** loadProjectTemplate for `leclap render`, read once: every pass of one read (each format) compiles `load`. */
export async function renderTemplate(
  ref: string,
  passed: RenderFlags,
  options: ProjectTemplateOptions
): Promise<RenderTemplate> {
  const loaded = await loadProjectTemplate(ref, passed, options);

  return { ...loaded, load: async () => loaded.template };
}

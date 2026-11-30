import path from 'node:path';
import type { CompileReporter, ProjectConfig, QcReport, TemplateDescriptor } from 'ffmpeg-video-composer';
import { contentBase, contentFromArg } from './content-file.js';
import { findProjectFile } from './project-file.js';
import { renderTemplate } from './project-template.js';
import { renderFlags, type RenderArgs } from './render-flags.js';
import { buildProjectConfig, type RenderFlags } from './render-args.js';
import { assertOutputIsNotInput } from './render-manifest.js';
import { parsePosterFlag, type PosterFlag, type PosterOutcome } from './poster.js';
import { parsePreviewFlag, type PreviewFlag, type PreviewOutcome } from './preview.js';
import { parsePrBlockFlag, type PrHost } from './pr-block.js';
import { parseMaxSize } from './output-size.js';
import type { TemplateRef } from './template-ref.js';
import type { Advisory, AdvisoryMemory } from './render-fit.js';

// Everything a render pass needs, read from the CLI flags, the content file and the project file. A watch pass
// reads all three again (`reread`), so it never mixes the new version of one with the old version of another.
export interface RenderOptions {
  /** The template as given: a file path, or the id of a packaged template. */
  templatePath: string;
  /** The absolute path of the template file; none for a packaged template. */
  templateFile?: string;
  projectConfig: ProjectConfig & { buildDir: string };
  /** The template a pass compiles, read through the shared project path (descriptor flags, the brand theme). */
  loadTemplate: () => Promise<TemplateDescriptor>;
  outputAbs?: string;
  /** The folder of leclap.config.json, else cwd (captures must sit inside it), and the content file's folder. */
  media?: { root: string; base: string };
  /** The content file and the project file: a watch re-renders when one changes. */
  watchFiles?: string[];
  /** The same options read again from the files (a watch pass). */
  reread?: () => Promise<RenderOptions>;
  quiet: boolean;
  json: boolean;
  verbose: boolean;
  watch: boolean;
  /** `--manifest`: write `<output>.manifest.json` next to the video. */
  manifest: boolean;
  /** `--allow-degraded`: render even when the FFmpeg cannot run a filter the template needs (the filter is dropped). */
  allowDegraded: boolean;
  /** The features the last pass rendered without (only with `--allow-degraded`). */
  degraded?: string[];
  /** The last render's QC report (`--qc`), read after the render settles. */
  qc?: QcReport;
  /** The advisories of the last render pass (validation and copy), printed on stderr and carried by `--json`. */
  advisories?: Advisory[];
  /** What the run has printed; shared by reference with the per-format and per-pass copies of these options. */
  advisoryMemory: AdvisoryMemory;
  /** `--poster`: write `<output>.webp` next to the video. */
  poster: PosterFlag;
  /** `--preview`: write `<output>.preview.webp`, a looping WebP of the first hold. */
  preview: PreviewFlag;
  /** `--max-size`: fail a render whose output is larger than this many bytes. */
  maxBytes?: number;
  /** `--pr-block`: write `<output>.pr.md` for this host. */
  prBlock?: PrHost;
  /** The description block the last render wrote; shared by reference like the poster outcome. */
  prBlockOutcome: { current?: string };
  /** The poster the last render wrote; shared by reference with the per-format copies of these options. */
  posterOutcome: { current?: PosterOutcome };
  /** The preview the last render wrote; shared by reference like the poster outcome. */
  previewOutcome: { current?: PreviewOutcome };
}

export interface ModeFlags {
  quiet: boolean;
  json: boolean;
  verbose: boolean;
  watch: boolean;
  output?: string;
  manifest: boolean;
  allowDegraded?: boolean;
  poster?: string | boolean;
  preview?: string | boolean;
  /** `--max-size` and `--pr-block` as given; `optionsFor` checks them. */
  maxSize?: unknown;
  prBlock?: unknown;
}

type OptionsTemplate = { ref: string; file?: string; load: RenderOptions['loadTemplate'] };

/** RenderOptions from the flags; throws on a bad `--field`/`--video` value or an output that is an input. */
export function optionsFor(template: OptionsTemplate, flags: RenderFlags, mode: ModeFlags): RenderOptions {
  const outputAbs = mode.output ? path.resolve(process.cwd(), mode.output) : undefined;
  const maxBytes = parseMaxSize(mode.maxSize);
  const prBlock = parsePrBlockFlag(mode.prBlock);
  const projectConfig = buildProjectConfig(process.cwd(), flags, template.file);
  const videos = Object.values(projectConfig.userVideoPaths ?? {});

  assertOutputIsNotInput(outputAbs, template.file ? [template.file, ...videos] : videos);

  return {
    templatePath: template.ref,
    templateFile: template.file,
    projectConfig,
    loadTemplate: template.load,
    outputAbs,
    quiet: mode.quiet,
    json: mode.json,
    verbose: mode.verbose,
    watch: mode.watch,
    manifest: mode.manifest,
    allowDegraded: mode.allowDegraded ?? false,
    poster: parsePosterFlag(mode.poster),
    preview: parsePreviewFlag(mode.preview),
    ...(maxBytes !== undefined && { maxBytes }),
    ...(prBlock && { prBlock }),
    posterOutcome: {},
    previewOutcome: {},
    prBlockOutcome: {},
    advisoryMemory: { last: new Set(), late: new Set() },
  };
}

export interface RenderInputs {
  args: RenderArgs & { template: string; content?: string; config?: string };
  rawArgs: readonly string[] | undefined;
  mode: ModeFlags;
  /** The template the positional names, when the command resolved it first (to report a miss early). */
  found?: TemplateRef;
}

/** The options of a render: the content file, then the template with the project file's defaults under the flags. */
export async function readRenderOptions(inputs: RenderInputs): Promise<RenderOptions> {
  const { args, rawArgs, mode, found } = inputs;
  const cwd = process.cwd();
  const content = await contentFromArg(args.content, cwd);
  const passed = renderFlags(args, rawArgs, content);
  const { ref, flags, root, load } = await renderTemplate(args.template, passed, { cwd, config: args.config, found });
  const watchFiles = [args.content && path.resolve(cwd, args.content), findProjectFile(cwd, args.config)];

  return {
    ...optionsFor({ ref: args.template, file: ref.path, load }, flags, mode),
    media: { root, base: contentBase(args.content, cwd) },
    watchFiles: watchFiles.filter((file): file is string => Boolean(file)),
    reread: () => readRenderOptions({ args, rawArgs, mode }),
  };
}

type Compile = (opts: RenderOptions, reporter: CompileReporter) => Promise<string>;

/** A watch pass: the options read again, compiled; its QC report and poster land on the watch's options. */
export function rereadEachPass(opts: RenderOptions, compile: Compile): (reporter: CompileReporter) => Promise<string> {
  return async (reporter) => {
    const fresh = opts.reread
      ? {
          ...(await opts.reread()),
          posterOutcome: opts.posterOutcome,
          previewOutcome: opts.previewOutcome,
          prBlockOutcome: opts.prBlockOutcome,
          advisoryMemory: opts.advisoryMemory,
        }
      : opts;

    try {
      return await compile(fresh, reporter);
    } finally {
      opts.qc = fresh.qc;
      opts.degraded = fresh.degraded;
    }
  };
}

import { defineCommand } from 'citty';
import path from 'node:path';
import pc from 'picocolors';
import { compile, type CompileReporter, type RenderManifest } from 'ffmpeg-video-composer';
import { setEngineLogLevel } from '../log.js';
import { LiveRenderer, finishSuccess, makeReporter } from '../render-progress.js';
import { CONFIG_ARG } from '../project-template.js';
import { CONTENT_ARG, bindChecked } from '../render-args.js';
import { summaryLine, safeSize } from '../render-format.js';
import { renderWatch } from '../render-watch.js';
import { readRenderOptions, rereadEachPass, type RenderOptions } from '../render-options.js';
import { ensureBuildDir, finalizeOutput, writeManifest } from '../render-manifest.js';
import { fail, hint } from '../ui.js';
import { compileFailure, errorMessage, printErrorHints } from '../render-errors.js';
import { checkCopy, announceAdvisories, announceLate, renderAdvisories, validationAdvisories } from '../render-fit.js';
import { TEMPLATE_ARG_DESCRIPTION, resolveTemplateRef, type TemplateRef } from '../template-ref.js';
import { printHeader } from '../render-header.js';
import { failedChecks, reportQc } from '../render-qc.js';
import { FORMAT_ARGS, multiFormatRun, runFormats } from '../render-formats.js';
import {
  OutputTooLarge,
  declaresViewports,
  maxSizeFailure,
  outputSizeAdvisory,
  parseMaxSize,
  sizeFailureJson,
} from '../output-size.js';
import { posterFailureJson, posterFlagOr, posterJson, printPoster, settlePoster, writePoster } from '../poster.js';

// Fail with a machine-readable `{ok:false,error}` on stdout in --json mode (so a consumer parsing
// stdout still gets the documented shape), or a coloured human error on stderr otherwise. Exits 1.
function emitError(message: string, json: boolean): never {
  if (json) process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);

  if (!json) console.error(fail(message));

  return process.exit(1);
}

// The template the positional names; a miss is a clean error + exit.
function templateRef(ref: string, json: boolean): Promise<TemplateRef> {
  return resolveTemplateRef(ref, process.cwd()).catch((error: unknown) => emitError(errorMessage(error), json));
}

// Load the template, compile, and place the output. Throws on failure,
// with the engine's own cause (e.g. which section failed) when it reported one.
async function compileOnce(opts: RenderOptions, reporter?: CompileReporter): Promise<string> {
  const template = await opts.loadTemplate();
  const projectConfig = await bindChecked(opts.projectConfig, template, { ...opts.media, outputAbs: opts.outputAbs });

  const copy = await checkCopy(template, projectConfig);
  opts.advisories = renderAdvisories({ warnings: await validationAdvisories(template, projectConfig) }, copy);
  announceAdvisories(opts.advisories, opts.advisoryMemory);

  const captured: { error?: Error; manifest?: RenderManifest } = {};
  const result = await compile(projectConfig, template, {
    ...reporter,
    onError: (error) => {
      captured.error = error;
    },
    onQc: (report) => (opts.qc = report),
    ...(opts.manifest && { onManifest: (manifest: RenderManifest) => (captured.manifest = manifest) }),
  });

  if (!result) throw compileFailure(captured.error);

  const output = await finalizeOutput(result, opts.outputAbs);

  checkOutputSize(output, template, opts);

  // The poster is written before the manifest so the manifest can carry its digest. A failed poster keeps the video.
  opts.posterOutcome.current = await settlePoster(
    () => writePoster(output, template, opts.poster, projectConfig),
    captured.manifest,
    (manifest) => writeManifest(output, manifest)
  );

  return output;
}

// The size of the written output: past --max-size the run fails and the video stays; an evidence video over the
// attachment limit is an advisory, printed with the others and carried by --json.
function checkOutputSize(output: string, template: unknown, opts: RenderOptions): void {
  const bytes = safeSize(output);
  const shown = path.relative(process.cwd(), output) || output;
  const failure = opts.maxBytes === undefined ? null : maxSizeFailure(bytes, shown, opts.maxBytes);

  if (failure) throw new OutputTooLarge(failure, bytes);

  const advisory = outputSizeAdvisory({ bytes, output: shown, evidence: declaresViewports(template) });

  if (!advisory) return;

  opts.advisories = [...(opts.advisories ?? []), advisory];
  announceLate(advisory, opts.advisoryMemory);
}

export const render = defineCommand({
  meta: { name: 'render', description: 'Compile a video from a template JSON' },
  args: {
    template: { type: 'positional', description: TEMPLATE_ARG_DESCRIPTION, required: true },
    output: { type: 'string', alias: 'o', description: 'Copy the rendered video to this path' },
    field: { type: 'string', description: 'Set a template variable: --field key=value (repeatable)' },
    set: { type: 'string', description: 'Set a declared field (global.fields): --set name=value (repeatable)' },
    ...CONTENT_ARG,
    ...CONFIG_ARG,
    video: { type: 'string', description: 'Map a project_video section to a file: --video section=path (repeatable)' },
    locale: { type: 'string', description: 'Locale for translated text (e.g. en, fr)' },
    orientation: { type: 'string', description: 'Override the format: landscape, portrait, square, feed, classic…' },
    aspect: { type: 'string', description: 'Render a custom frame ratio W:H (integers, 1:4 to 4:1), e.g. 5:4' },
    resolution: { type: 'string', description: 'Override the short side: 720p | 1080p | 4k (4k is heavy)' },
    ...FORMAT_ARGS,
    assets: { type: 'string', description: 'Assets directory (default ./assets)' },
    fonts: { type: 'string', description: 'A dir for global.fonts after the template dir (repeatable)' },
    build: { type: 'string', description: 'Build/output directory (default ./build)' },
    watch: {
      type: 'boolean',
      description: 'Re-render when the template, its assets, --content or leclap.config.json change',
      default: false,
    },
    quiet: { type: 'boolean', alias: 'q', description: 'Print only the final result', default: false },
    json: { type: 'boolean', description: 'Emit a machine-readable JSON result', default: false },
    verbose: { type: 'boolean', description: 'Stream the underlying engine logs', default: false },
    manifest: { type: 'boolean', description: 'Write <output>.manifest.json (digests for verify)', default: false },
    poster: {
      type: 'boolean',
      description: 'Write <output>.webp (the first comparison hold); --poster=<seconds | m:ss> sets the time',
      default: false,
    },
    deterministic: {
      type: 'boolean',
      description: 'Bit-exact muxing + pinned encoder threads (--no-deterministic to disable)',
      default: true,
    },
    'max-size': { type: 'string', description: 'Fail when the output is larger than this many MB' },
    qc: { type: 'boolean', description: 'Check the output (format + content); exit 1 on a failure', default: false },
    cache: { type: 'string', description: 'Per-section render cache directory' },
    downloadModel: { type: 'boolean', description: 'Allow the one-time whisper model download', default: false },
    allowRawFilters: { type: 'boolean', description: 'Trust raw filters (trusted templates only)', default: false },
  },
  async run({ args, rawArgs }) {
    const json = args.json;
    const quiet = args.quiet || json;
    const verbose = args.verbose && !json;

    // --verbose streams the engine's own logs to stdout; otherwise the CLI owns the terminal (engine
    // silent, logs teed to a file + live region). JSON mode is always silent.
    setEngineLogLevel(verbose ? 'info' : 'silent');
    process.env.LECLAP_CLI_UI = '1';

    // subtitles.transcribe resolves during the render (whisper.cpp); the model download is opt-in.
    if (args.downloadModel) process.env.LECLAP_WHISPER_DOWNLOAD = '1';

    // Checked first: `--poster 2.5 t.json` would otherwise fail as a missing template named 2.5.
    const poster = posterFlagOr(rawArgs, args.poster, (message) => emitError(message, json));

    const maxBytes = (() => {
      try {
        return parseMaxSize(args['max-size']);
      } catch (error) {
        return emitError(errorMessage(error), json);
      }
    })();

    // A template that names nothing is a clean error + exit before the content is read.
    const found = await templateRef(args.template, json);
    const mode = {
      quiet,
      json,
      verbose,
      watch: args.watch,
      output: args.output,
      manifest: args.manifest,
      poster,
      maxBytes,
    };
    // A missing or malformed --content file, a bad project file or a bad --field is a clean error + exit.
    const opts = await readRenderOptions({ args, rawArgs, mode, found }).catch((error: unknown) =>
      emitError(errorMessage(error), json)
    );

    await ensureBuildDir(opts.projectConfig.buildDir);

    // --formats: one render per format, each to <output>-<format>.mp4 (render-formats.ts).
    if (args.formats) return runFormats(args.formats, multiFormatRun(opts, compileOnce));

    await dispatch(opts);
  },
});

async function dispatch(opts: RenderOptions): Promise<void> {
  if (opts.json) {
    await renderJson(opts);

    return;
  }

  if (!opts.quiet) {
    await printHeader(opts.projectConfig, process.cwd());
  }

  // --watch ignores non-interactive sessions (nothing to repaint); fall through to a single render.
  if (opts.watch && process.stdout.isTTY) {
    await renderWatch(opts, rereadEachPass(opts, compileOnce));

    return;
  }

  await (opts.verbose ? renderVerbose(opts) : renderWithReporter(opts));
}

// JSON mode: one machine-readable object, no colour/progress. Exit 1 on failure.
async function renderJson(opts: RenderOptions): Promise<void> {
  const startedAt = Date.now();

  try {
    const output = await compileOnce(opts);
    const failed = failedChecks(opts.qc);
    const result = {
      ok: failed.length === 0,
      output,
      bytes: safeSize(output),
      durationMs: Date.now() - startedAt,
      ...((opts.advisories?.length ?? 0) > 0 && { warnings: opts.advisories }),
      ...posterJson(opts.posterOutcome.current),
    };
    const qc = opts.qc && {
      qc: opts.qc,
      ...(failed.length > 0 && { error: `output QC failed: ${failed.join(', ')}` }),
    };
    process.stdout.write(`${JSON.stringify({ ...result, ...qc })}\n`);

    if (failed.length > 0) process.exit(1);
  } catch (error) {
    const failure = { ok: false, error: errorMessage(error), ...posterFailureJson(error), ...sizeFailureJson(error) };
    process.stdout.write(`${JSON.stringify(failure)}\n`);
    process.exit(1);
  }
}

async function renderVerbose(opts: RenderOptions): Promise<void> {
  console.log(`Rendering ${pc.bold(path.basename(opts.templatePath))}…`);
  const startedAt = Date.now();

  try {
    const output = await compileOnce(opts);
    console.log(summaryLine(output, startedAt, process.cwd(), Date.now()));
    printPoster(opts.posterOutcome.current, opts.quiet);
  } catch (error) {
    printErrorHints(error);
    process.exit(1);
  }

  if (reportQc(opts.qc, false)) process.exit(1);
}

function finishRenderError(error: unknown, live: LiveRenderer | null, quiet: boolean, logRel: string): never {
  live?.finishError();

  if (!quiet) console.error(hint(`  full log → ${logRel}`));
  printErrorHints(error);
  process.exit(1);
}

async function renderWithReporter(opts: RenderOptions): Promise<void> {
  const live =
    process.stdout.isTTY && !opts.quiet
      ? new LiveRenderer(`Rendering ${pc.bold(path.basename(opts.templatePath))}…`)
      : null;
  const { reporter, flushLog, logRel } = makeReporter(opts.projectConfig.buildDir, live);

  if (live) live.start();

  if (!live && !opts.quiet) console.log(`Rendering ${pc.bold(path.basename(opts.templatePath))}…`);

  try {
    const output = await compileOnce(opts, reporter);
    flushLog();
    finishSuccess(output, Date.now(), live, opts.quiet ? null : logRel);
    printPoster(opts.posterOutcome.current, opts.quiet);
  } catch (error) {
    flushLog();
    finishRenderError(error, live, opts.quiet, logRel);
  }

  if (reportQc(opts.qc, opts.quiet)) process.exit(1);
}

import path from 'node:path';
import {
  FORMAT_NAMES,
  aspectOrientation,
  baseFormat,
  declaredFormats,
  isFormatName,
  markerFormats,
  type FormatName,
  type ProjectConfig,
} from 'ffmpeg-video-composer';
import { safeSize, summaryLine } from './render-format.js';
import { degradedSummary } from './render-capability.js';
import type { Advisory } from './render-fit.js';
import { sizeFailureJson } from './output-size.js';
import { errorMessage, printErrorHints } from './render-errors.js';

// `leclap render --formats all|landscape,portrait`: one story, one render per format, each to
// `<output>-<format>.mp4`. Pure helpers (flag parsing, output naming) plus the loop, which takes the
// single-format compile as a callback so it never imports the render command back.

/**
 * The formats `--formats` asks for: `all` is every format the template declares (its base orientation,
 * each `formats` key, each format a `$format` value names); otherwise a comma-separated list.
 */
export function parseFormatsFlag(value: string, template: unknown): FormatTarget[] {
  if (value.trim() === 'all') return allTargets(template);

  const names = [
    ...new Set(
      value
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean)
    ),
  ];
  const unknown = names.filter((name) => !isFormatName(name));

  if (names.length === 0 || unknown.length > 0) {
    throw new Error(`--formats expects all or a list of ${FORMAT_NAMES.join(', ')}, got "${value}"`);
  }

  return FORMAT_NAMES.filter((name) => names.includes(name));
}

/** A format name, or the "WxH" label of a template's own custom `aspect`. */
export type FormatTarget = string;

// `all`: the declared formats. A template with a custom aspect renders that frame itself (labelled "5x4"),
// not the nearest base format it falls back to for markers, unless a marker or override names that format.
function allTargets(template: unknown): FormatTarget[] {
  const declared = declaredFormats(template);
  const global = (template as { global?: { aspect?: unknown }; formats?: object } | null)?.global;
  const own = typeof global?.aspect === 'string' ? aspectOrientation(global.aspect) : undefined;

  if (own === undefined || isFormatName(own)) return declared;

  const formats = (template as { formats?: object }).formats ?? {};
  const base = baseFormat(template);
  const named = Object.hasOwn(formats, base) || markerFormats(template).has(base);

  return [...declared.filter((name) => name !== base || named), own.replace(':', 'x')];
}

/** `--format` value, checked against the engine's formats. */
export function parseFormatFlag(value: string): FormatName {
  if (!isFormatName(value)) throw new Error(`--format expects ${FORMAT_NAMES.join(' | ')}, got "${value}"`);

  return value;
}

/**
 * Where one format of a multi-format render goes: `<output>-<format><ext>` (`.mp4` when the output has
 * no extension), or `<cwd>/<template name>-<format>.mp4` without `--output`.
 */
export function formatOutputPath(
  output: string | undefined,
  templatePath: string,
  format: FormatTarget,
  cwd: string
): string {
  const base = output ?? path.resolve(cwd, `${path.basename(templatePath, path.extname(templatePath))}.mp4`);
  const ext = path.extname(base) || '.mp4';
  const stem = path.extname(base) ? base.slice(0, -ext.length) : base;

  return `${stem}-${format}${ext}`;
}

export interface FormatRender {
  format: FormatTarget;
  output: string;
}

/** Render each format in turn (they share the build directory), stopping at the first failure. */
export async function renderEachFormat(
  formats: readonly FormatTarget[],
  outputFor: (format: FormatTarget) => string,
  compileFormat: (format: FormatTarget, output: string) => Promise<string>
): Promise<FormatRender[]> {
  // Sequential on purpose: the formats share one build directory.
  return formats.reduce<Promise<FormatRender[]>>(async (previous, format) => {
    const rendered = await previous;

    return [...rendered, { format, output: await compileFormat(format, outputFor(format)) }];
  }, Promise.resolve([]));
}

/** The `render` flags that pick formats (spread into the command's args). */
export const FORMAT_ARGS = {
  format: {
    type: 'string',
    description: 'Render one format of the template: landscape | portrait | square | feed | classic | cinema | tall',
  },
  formats: {
    type: 'string',
    description: 'Render several formats, each to <output>-<format>.mp4: all | landscape,portrait,feed',
  },
} as const;

export interface MultiFormatRun {
  templatePath: string;
  outputAbs?: string;
  json: boolean;
  quiet: boolean;
  /** The template as render compiles it (render reads it once, through the shared project path). */
  template: () => Promise<unknown>;
  /** Compile one format and place it at `output`; resolves to the path written. */
  compile: (format: FormatTarget, output: string) => Promise<string>;
  /** The advisories of the format's last compile, for the JSON report. */
  advisories?: (format: FormatTarget) => Advisory[];
  /** The filters the format's last compile dropped, for the final line and the JSON report. */
  degraded?: (format: FormatTarget) => string[];
}

interface SingleRenderOptions {
  advisories?: Advisory[];
  degraded?: string[];
  templatePath: string;
  outputAbs?: string;
  json: boolean;
  quiet: boolean;
  projectConfig: ProjectConfig;
  loadTemplate: () => Promise<unknown>;
}

/** The multi-format run of a single-format render: each format compiles with `projectConfig.format` set. */
export function multiFormatRun<O extends SingleRenderOptions>(
  opts: O,
  compileOnce: (opts: O) => Promise<string>
): MultiFormatRun {
  const advised = new Map<FormatTarget, Advisory[]>();
  const dropped = new Map<FormatTarget, string[]>();

  return {
    templatePath: opts.templatePath,
    outputAbs: opts.outputAbs,
    json: opts.json,
    quiet: opts.quiet,
    template: opts.loadTemplate,
    // A custom aspect label renders the template's own frame: no format to request.
    compile: async (format, outputAbs) => {
      const pass = {
        ...opts,
        outputAbs,
        projectConfig: { ...opts.projectConfig, ...(isFormatName(format) && { format }) },
      };
      const output = await compileOnce(pass);

      advised.set(format, pass.advisories ?? []);
      dropped.set(format, pass.degraded ?? []);

      return output;
    },
    advisories: (format) => advised.get(format) ?? [],
    degraded: (format) => dropped.get(format) ?? [],
  };
}

function report(rendered: FormatRender[], startedAt: number, run: MultiFormatRun): void {
  if (run.json) {
    const lists = rendered.map((entry) => run.advisories?.(entry.format) ?? []);
    const same = lists.every((list) => JSON.stringify(list) === JSON.stringify(lists[0]));
    const outputs = rendered.map((entry, index) => ({
      ...entry,
      bytes: safeSize(entry.output),
      ...(!same && lists[index].length > 0 && { warnings: lists[index] }),
    }));
    const warnings = same && lists[0]?.length > 0 ? { warnings: lists[0] } : {};
    const dropped = degradedSummary(rendered.flatMap((entry) => run.degraded?.(entry.format) ?? []));
    const degraded = dropped ? { degraded: dropped } : {};
    process.stdout.write(
      `${JSON.stringify({ ok: true, outputs, ...warnings, ...degraded, durationMs: Date.now() - startedAt })}\n`
    );

    return;
  }

  for (const entry of rendered) {
    const dropped = degradedSummary(run.degraded?.(entry.format) ?? []);
    console.log(
      `${entry.format.padEnd(9)} ${summaryLine(entry.output, startedAt, process.cwd(), Date.now(), dropped)}`
    );
  }
}

/** `--formats`: render every requested format, report each output; exit 1 on the first failure. */
export async function runFormats(flag: string, run: MultiFormatRun): Promise<void> {
  const startedAt = Date.now();

  try {
    const formats = parseFormatsFlag(flag, await run.template());

    if (!run.quiet) console.log(`Rendering ${formats.join(', ')} of ${path.basename(run.templatePath)}…`);

    const rendered = await renderEachFormat(
      formats,
      (format) => formatOutputPath(run.outputAbs, run.templatePath, format, process.cwd()),
      run.compile
    );

    report(rendered, startedAt, run);
  } catch (error) {
    if (run.json) {
      const failure = { ok: false, error: errorMessage(error), ...sizeFailureJson(error) };
      process.stdout.write(`${JSON.stringify(failure)}\n`);
    }

    if (!run.json) printErrorHints(error);

    process.exit(1);
  }
}

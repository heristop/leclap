import { defineCommand } from 'citty';
import pc from 'picocolors';
import {
  TemplateValidator,
  expandSectionsSafe,
  geometryApproxNote,
  nodeGeometryWarnings,
  nodeGlyphWarnings,
  nodeLabelFit,
  renderedGeometryWarnings,
  templateFontErrors,
  type FieldInput,
  type MotionWarning,
  type TemplateDescriptor,
} from 'ffmpeg-video-composer';
import { setEngineLogLevel } from '../log.js';
import { resolveAssetsDir } from '../resolve-assets-dir.js';
import { contentBase, contentFromArg } from '../content-file.js';
import { motionFindings, toAdvisory } from '../render-fit.js';
import { mediaRefusals } from '../bound-media.js';
import { templateCaptureChecks } from '../capture-size.js';
import { engineCaptureProbe } from '../capture-probe.js';
import { CONFIG_ARG, projectRoot } from '../project-file.js';
import { loadProjectTemplate } from '../project-template.js';
import { CONTENT_ARG, collectRepeated } from '../render-args.js';
import { TEMPLATE_ARG_DESCRIPTION } from '../template-ref.js';
import { success, fail, step, hint } from '../ui.js';
import { wordmark } from '../theme.js';
import type { RenderSummary, ValidationError, ValidationResult, ValidationWarning } from '../validate-result.js';

// Schema errors arrive as `sections.1.caption`; geometry findings — and what an agent edits against —
// use `sections[1].caption`. One notation in one report.
export function bracketPath(path: string): string {
  return path.replace(/\.(\d+)(?=\.|$)/g, '[$1]');
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

// Pure: turn a validation result into display lines (no IO). On failure, one line per error plus a
// count; on success a single confirmation. Warnings are advisory — they render on both paths, never
// decide between them, and are counted in the headline so "valid" followed by yellow lines does not
// read as a contradiction. Each finding's message already names the section, so the path follows it
// dimmed rather than leading it a second time. picocolors honours NO_COLOR.
export function formatValidation(result: ValidationResult): string[] {
  return [...formatFindings(result), ...motionLines(result.motionWarnings), ...renderLines(result.render)];
}

// One line per motion finding, its hint dimmed beneath it: what a motion director would change.
function motionLines(warnings: MotionWarning[] | undefined): string[] {
  return (warnings ?? []).flatMap((w) => [
    step(`${pc.cyan('~')} ${w.message} ${pc.dim(`${w.path} ${w.code}`)}`),
    ...(w.hint ? [hint(`      ${w.hint}`)] : []),
  ]);
}

function renderLines(render: RenderSummary | undefined): string[] {
  if (!render) {
    return [];
  }

  if (render.unavailable) {
    return [hint(`  rendered check skipped — ${render.unavailable}`)];
  }

  return [
    hint(`  rendered check: ${plural(render.measured, 'text')} measured from pixels in ${render.seconds.toFixed(1)}s`),
  ];
}

function formatFindings(result: ValidationResult): string[] {
  const found = result.warnings ?? [];
  const warnings = found.map((w) => step(`${pc.yellow('!')} ${w.message}${geometryApproxNote(w)} ${pc.dim(w.path)}`));
  const count = found.length + (result.motionWarnings?.length ?? 0);
  const warned = count > 0 ? ` — ${plural(count, 'warning')}` : '';

  if (result.success) {
    return [success(`Template is valid${warned}`), ...warnings];
  }

  const errors = result.errors ?? [];

  if (errors.length === 0) {
    return [fail(`Template is invalid${warned}`), ...warnings];
  }

  const lines = errors.flatMap(errorLines);

  return [fail(`Template is invalid (${plural(errors.length, 'problem')})${warned}`), ...lines, ...warnings];
}

// One line per error, plus a dimmed `→ hint` line under it when the validator knows the fix.
function errorLines(error: ValidationError): string[] {
  const line = step(`${pc.red('✗')} ${pc.bold(bracketPath(error.path))} — ${error.message}`);

  return error.hint ? [line, hint(`      → ${error.hint}`)] : [line];
}

// The exit code is driven solely by `success`; geometry (and any other) warnings must never flip it,
// or `leclap validate` stops being usable as a CI gate.
export function exitCodeFor(result: ValidationResult): number {
  return result.success ? 0 : 1;
}

export const validate = defineCommand({
  meta: { name: 'validate', description: 'Validate a template JSON without rendering' },
  args: {
    template: { type: 'positional', description: TEMPLATE_ARG_DESCRIPTION, required: true },
    json: { type: 'boolean', description: 'Emit a machine-readable JSON result', default: false },
    render: {
      type: 'boolean',
      description: 'Also render the sections with text and measure its contrast from pixels (needs FFmpeg; seconds)',
      default: false,
    },
    fonts: {
      type: 'string',
      description: "A directory global.fonts[].src may resolve in, after the template's own (repeatable)",
    },
    strict: {
      type: 'string',
      description: 'Treat this warning code as an error, e.g. --strict html_overflow (repeatable)',
    },
    ...CONTENT_ARG,
    ...CONFIG_ARG,
  },
  async run({ args, rawArgs }) {
    const json = args.json;
    const repeated = { fonts: repeatedFlag(rawArgs, 'fonts'), strict: repeatedFlag(rawArgs, 'strict') };
    const result = await runValidation(args.template, json, args.render, args, repeated);

    const output = json ? `${JSON.stringify(result)}\n` : `${formatValidation(result).join('\n')}\n`;
    process.stdout.write(output);

    // `process.exitCode`, never `process.exit()`: writes to a pipe are asynchronous on POSIX, and
    // exiting outright discards whatever libuv has still queued. Piping `--json` into `jq` was
    // losing everything past the first pipe buffer — 64KB of a 600KB payload — which is exactly the
    // failing-template case that produces the most errors, and now also carries the warnings array.
    process.exitCode = exitCodeFor(result);
  },
});

// Every value of a repeatable flag; a programmatic run may pass no rawArgs.
function repeatedFlag(rawArgs: readonly string[] | undefined, name: string): string[] {
  return rawArgs ? collectRepeated(rawArgs, name) : [];
}

// What validation reads: the template through the project file, the --content values, and where a render
// would look for files.
interface Loaded {
  data: unknown;
  fields?: Record<string, FieldInput>;
  project?: Record<string, unknown>;
  dirs: AssetDirs;
}

// The project file adds font directories, the brand theme, the `{{ project.* }}` values (they back the merged
// scopes) and the assets directory a render reads (`assets`, resolved next to it, else ./assets); it supplies no
// field values, so a repeat stays lenient.
async function loadForValidation(
  templatePath: string,
  args: { content?: string; config?: string },
  fonts: string[]
): Promise<Loaded> {
  const loaded = await loadProjectTemplate(
    templatePath,
    { fonts },
    { cwd: process.cwd(), config: args.config, ffmpeg: false }
  );
  const fields = args.content === undefined ? undefined : await contentFromArg(args.content, process.cwd());

  return {
    data: loaded.template,
    fields,
    project: loaded.flags.project,
    dirs: { assetsDir: loaded.flags.assets ?? resolveAssetsDir(process.cwd()), fontDirs: loaded.fontDirs },
  };
}

// Load + validate, mapping a missing file or JSON syntax error into a structured result (so both the
// human and --json paths render it uniformly). Prints the wordmark only in the human path.
async function runValidation(
  templatePath: string,
  json: boolean,
  render: boolean,
  args: { content?: string; config?: string },
  repeated: { fonts: string[]; strict: string[] }
): Promise<ValidationResult> {
  if (!json) process.stdout.write(wordmark());

  let loaded: Loaded;

  try {
    loaded = await loadForValidation(templatePath, args, repeated.fonts);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    if (!json) console.log(hint(`  ${templatePath}`));

    return { success: false, errors: [{ path: templatePath, message, code: 'load_error' }] };
  }

  const { data, fields, project, dirs } = loaded;
  const validator = new TemplateValidator();
  const inputs = { fields, project };
  const measured = await attachGeometryWarnings(validator, data, render, inputs, dirs.assetsDir);
  const fitted = await attachLabelFit(
    await attachMediaErrors(await attachFontErrors(measured, asRendered(data, inputs), dirs), data, inputs, args),
    data,
    inputs,
    dirs
  );
  const checked = await attachGlyphWarnings(fitted, data, inputs, dirs);

  return promoteStrict(attachMotionWarnings(validator, data, checked, fields), repeated.strict);
}

// The files the --content values name in `media` fields, checked as render would before binding them (R19).
async function attachMediaErrors(
  result: ValidationResult,
  data: unknown,
  inputs: RenderInputs,
  files: { config?: string; content?: string }
): Promise<ValidationResult> {
  const { fields } = inputs;

  if (fields === undefined) return result;

  const refusals = await mediaRefusals(
    data as TemplateDescriptor,
    fields,
    projectRoot(process.cwd(), files.config),
    contentBase(files.content, process.cwd())
  );

  if (refusals.length > 0) return { ...result, success: false, errors: [...(result.errors ?? []), ...refusals] };

  return attachCaptureFindings(result, data, inputs);
}

// The captures against the size of their viewport: a size that is not its viewport's is an error, a rect past
// the capture an advisory (the same findings a render makes before it compiles).
async function attachCaptureFindings(
  result: ValidationResult,
  data: unknown,
  inputs: RenderInputs
): Promise<ValidationResult> {
  const found = await templateCaptureChecks(data, inputs, engineCaptureProbe);
  const warnings = [...(result.warnings ?? []), ...found.warnings.map(toAdvisory)];

  return {
    ...result,
    ...(found.errors.length > 0 && {
      success: false,
      errors: [...(result.errors ?? []), ...found.errors.map((error) => ({ ...error, kind: 'judgement' as const }))],
    }),
    ...(warnings.length > 0 && { warnings }),
  };
}

// Where a render looks for files: the assets dir, and the font dirs before it.
interface AssetDirs {
  assetsDir: string;
  fontDirs: string[];
}

// What a render of the template would be given: the `--content` values and the project file's values.
interface RenderInputs {
  fields?: Record<string, FieldInput>;
  project?: Record<string, unknown>;
}

// `--strict <code>`: a warning with that code becomes an error, so a CI gate can fail on a finding that is
// advisory by default (html_overflow, a geometry or motion code).
export function promoteStrict(result: ValidationResult, codes: readonly string[]): ValidationResult {
  if (codes.length === 0) return result;

  const strict = new Set(codes);
  const promoted: ValidationError[] = [
    ...(result.warnings ?? []).filter((w) => strict.has(w.code)),
    ...(result.motionWarnings ?? []).filter((w) => strict.has(w.code)),
  ].map((w) => ({ path: w.path, message: w.message, code: w.code, kind: 'judgement' as const }));

  if (promoted.length === 0) return result;

  const { warnings, motionWarnings, ...rest } = result;
  const keptWarnings = (warnings ?? []).filter((w) => !strict.has(w.code));
  const keptMotion = (motionWarnings ?? []).filter((w) => !strict.has(w.code));

  return {
    ...rest,
    success: false,
    errors: [...(result.errors ?? []), ...promoted],
    ...(keptWarnings.length > 0 && { warnings: keptWarnings }),
    ...(keptMotion.length > 0 && { motionWarnings: keptMotion }),
  };
}

// The comparison pane labels and chips, measured in the font a render draws them with: one that does not fit
// its pill or pane fails validation (label_overflow); a font that cannot be loaded is a warning (label_unmeasured).
async function attachLabelFit(
  result: ValidationResult,
  data: unknown,
  inputs: RenderInputs,
  dirs: AssetDirs
): Promise<ValidationResult> {
  const fit = await nodeLabelFit(data, { ...inputs, ...dirs });
  const warnings = [...(result.warnings ?? []), ...fit.warnings];

  return {
    ...result,
    ...(fit.errors.length > 0 && { success: false, errors: [...(result.errors ?? []), ...fit.errors] }),
    ...(warnings.length > 0 && { warnings }),
  };
}

// The descriptor whose `global` a render reads: a merged scope (`"fonts": "{{ evidence.fonts }}"`) filled from the
// project file and the content. The raw template when it does not expand (its errors are reported elsewhere).
function asRendered(data: unknown, inputs: RenderInputs): unknown {
  const expansion = expandSectionsSafe(data, inputs.fields, { project: inputs.project });

  return expansion.ok ? expansion.data : data;
}

// A character the font chosen for an html layer has no glyph for draws as a box: glyph_missing, advisory (the
// comparison labels report theirs through the label fit).
async function attachGlyphWarnings(
  result: ValidationResult,
  data: unknown,
  inputs: RenderInputs,
  dirs: AssetDirs
): Promise<ValidationResult> {
  const gaps = await nodeGlyphWarnings(data, { ...inputs, ...dirs });

  return gaps.length === 0 ? result : { ...result, warnings: [...(result.warnings ?? []), ...gaps] };
}

// The files global.fonts declares, opened where a `leclap render` of this template would read them (the
// template's directory, --fonts, then the assets dir): a missing, unreadable or non-font file fails validation.
async function attachFontErrors(result: ValidationResult, data: unknown, dirs: AssetDirs): Promise<ValidationResult> {
  const errors = await templateFontErrors(data, dirs);

  return errors.length === 0 ? result : { ...result, success: false, errors: [...(result.errors ?? []), ...errors] };
}

// Render-free and synchronous; only for a parsed descriptor (a schema failure has nothing to time).
// Absent, not empty, when there is nothing to say — the same zero-token rule as geometry.
// `fields`: the --content values, so a field the content fills is not reported missing.
function attachMotionWarnings(
  validator: TemplateValidator,
  data: unknown,
  result: ValidationResult,
  fields?: Record<string, FieldInput>
): ValidationResult {
  if (!result.success) {
    return result;
  }

  // validateTemplate already reported the comparison findings with the content's values: one line each.
  const motionWarnings = motionFindings(validator, data, fields, result.warnings ?? []);

  return motionWarnings.length > 0 ? { ...result, motionWarnings } : result;
}

type GeometryDescriptor = Parameters<typeof nodeGeometryWarnings>[0];

// `validateTemplate`'s `data` is a `TemplateDescriptor | Section` union (shared with `validateSection`);
// only the descriptor shape carries `sections`, so `'type' in descriptor` (a Section-only field) tells
// them apart. Geometry checks only make sense for a full descriptor, and only run when the descriptor
// parsed — schema failures without `data` skip straight through. Warnings are advisory: they attach
// alongside whatever `success`/`errors` the schema validator produced and never change them. The font
// loader tries the bundled fonts, then the catalog the renderer fetches from, and degrades to `null`
// per font (offline, unknown file) rather than throwing, so a miss falls back to approximate
// measurement instead of breaking validation.
async function attachGeometryWarnings(
  validator: TemplateValidator,
  data: unknown,
  render: boolean,
  inputs: RenderInputs,
  assetsDir: string
): Promise<ValidationResult> {
  const { warnings: advised = [], ...validated } = validator.validateTemplate(data, {
    ...(inputs.fields !== undefined && { fields: inputs.fields }),
    ...(inputs.project !== undefined && { project: inputs.project }),
  });
  // The advisories of a typed project block (the evidence rules) ride with the geometry warnings.
  const advisories: ValidationWarning[] = advised.map(toAdvisory);
  const result: ValidationResult = advisories.length > 0 ? { ...validated, warnings: advisories } : validated;
  const descriptor = validated.data;

  if (!descriptor || 'type' in descriptor) {
    return result;
  }

  if (render && result.success) {
    return attachRenderedWarnings(result, data, assetsDir);
  }

  // The RAW descriptor, not `result.data`: `validateTemplate` expands `{ type: "partial", ref }`
  // sections inline before it returns, which shifts every later index — so a caption the author
  // wrote at `sections[1]` behind a three-section partial came back reported at `sections[3]`, and
  // an agent editing that path would touch the wrong section. `getGeometryWarnings` expands for
  // itself and maps the findings back to authored indices, so it needs the descriptor as written.
  const warnings = [...advisories, ...(await nodeGeometryWarnings(data as GeometryDescriptor, { validator }))];

  // Absent, not empty: a clean template must not emit `"warnings":[]` — that is the zero-token
  // guarantee, and it only holds if the key itself disappears.
  if (warnings.length === 0) {
    return result;
  }

  // Passed through wholesale (code/severity/approx included): `--json` is documented to emit
  // whatever `getGeometryWarnings` returned, unreshaped.
  return { ...result, warnings };
}

// `--render`: the static findings refined by a real render of the sections with text, against the same
// assets dir a `leclap render` reads. The engine logs to stdout while it compiles, which would
// break `--json`, so it is silenced first. Advisory like the rest: `success` is left as it was.
async function attachRenderedWarnings(
  result: ValidationResult,
  data: unknown,
  assetsDir: string
): Promise<ValidationResult> {
  setEngineLogLevel('silent');

  const started = performance.now();
  const rendered = await renderedGeometryWarnings(data as GeometryDescriptor, { assetsDir });
  const seconds = Math.round((performance.now() - started) / 100) / 10;
  const render: RenderSummary = rendered.unavailable
    ? { measured: rendered.measured, seconds, unavailable: rendered.unavailable }
    : { measured: rendered.measured, seconds };

  const warnings = [...(result.warnings ?? []), ...rendered.warnings];

  return warnings.length > 0 ? { ...result, warnings, render } : { ...result, render };
}

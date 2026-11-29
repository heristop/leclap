// label_overflow, measured: the copy of every comparison pane label and chip, set in the font the renderer
// will draw it with (a face the template declares, else the registry's), against the pill and the pane it
// is drawn in. Both come from the renderer's own geometry (paneLabelGeometry), so the check and the drawing
// cannot drift apart. Node only, like the rest of the font-reading validation. A label whose font cannot be
// loaded is reported as label_unmeasured, a warning: the width is never guessed.

import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveFields } from '@/core/fields';
import { parseFontMetrics, type FontMetrics } from '@/core/font-metrics';
import { comparisonOrientation, comparisonRects, type Size } from '@/core/layout/comparison-geometry';
import { declaredFontFaces, templateFontSpecs } from '@/core/html/template-fonts';
import { loadTemplateFonts } from '@/core/html/template-font-load';
import { stagedFace, type StagedFace } from '@/core/template-font-pick';
import { drawnText, labelFontFile, paneLabelGeometry } from '@/editor/presets/layout-labels';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import FilesystemNodeAdapter from '../../platform/filesystem/FilesystemNodeAdapter';
import type AbstractLogger from '../../platform/logging/AbstractLogger';
import type { ValidationError } from '../validation/types';
import { authoredSectionPaths } from './authored-paths';
import type { FontLoader } from './bundled-font-loader';
import type { GeometryWarning } from './rules';
import { canvasOfGlobal } from './canvas';
import { measure, type TextVariables } from './text-measure';
import { glyphMissingWarning, missingGlyphs } from './missing-glyphs';
import { PartialError } from '@/core/partial-error';
import { resolveFormat } from '@/core/formats/resolve';
import { withinRequest } from '@/core/request-budget';

export interface LabelFitOptions {
  /** The field values of the render (a repeat's list, a `{{ field }}` in a label). */
  fields?: Record<string, unknown>;
  /** The `{{ project.* }}` values of the render (they back the merged scopes). */
  project?: Record<string, unknown>;
  loadFont: FontLoader;
  /** The assets dir and font dirs a render reads `global.fonts` from. */
  assetsDir?: string;
  fontDirs?: string[];
  /**
   * The format the render selects (`ProjectConfig.format`): resolved after the partials, repeats and fields, as
   * the build does, so a `formats.<f>.sections.<name>` patch reaches a section a partial or a repeat makes.
   */
  format?: string;
}

export interface LabelFit {
  /** `label_overflow`: blocking. */
  errors: ValidationError[];
  /** `label_unmeasured`: the font could not be loaded, so nothing was measured. */
  warnings: GeometryWarning[];
}

// Below this the excess is inside the noise between a glyph advance and what drawtext draws (BEFORE sits within a
// fraction of a px of its estimated pill).
const TOLERANCE_PX = 2;

type Bag = Record<string, unknown>;

const SILENT_LOGGER: AbstractLogger = { debug() {}, info() {}, warn() {}, error() {} };

function bag(value: unknown): Bag {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Bag) : {};
}

export interface Faces {
  /** The declared faces, each under a stand-in file name (`global.fonts[i]`) that only a loaded one resolves. */
  staged: StagedFace[];
  load: FontLoader;
}

// Every declared face that can be read, with the file name a render would pick it by; a face that cannot
// be read keeps its stand-in name and loads as null, so a label asking for it is unmeasured, not measured
// in another font.
export async function templateFaces(
  global: unknown,
  options: Pick<LabelFitOptions, 'loadFont' | 'assetsDir' | 'fontDirs'>
): Promise<Faces> {
  const specs = templateFontSpecs(global);
  const stand = declaredFontFaces(specs);
  const filesystem = new FilesystemNodeAdapter(SILENT_LOGGER);

  if (options.assetsDir) filesystem.setAssetsDir(options.assetsDir);

  filesystem.setFontDirs(options.fontDirs ?? []);

  const loaded = await Promise.all(
    specs.map((spec) => loadTemplateFonts([spec], (src) => filesystem.readTemplateFont(src)).catch(() => null))
  );
  const bytes = new Map<string, Uint8Array>(
    loaded.flatMap((faces, index) => (faces ? [[stand[index].file, faces[0].data] as const] : []))
  );

  return {
    staged: stand.map(stagedFace),
    load: async (file) => (file.startsWith('global.fonts[') ? (bytes.get(file) ?? null) : options.loadFont(file)),
  };
}

function variablesOf(global: unknown): TextVariables {
  const variables = bag(bag(global).variables);

  return Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, value]));
}

function overflow(
  path: string,
  what: 'label' | 'chip',
  width: number,
  available: number,
  size: number
): ValidationError {
  return {
    path,
    code: 'label_overflow',
    message: `the ${what} is ${Math.round(width)}px wide, ${Math.round(available)}px available at size ${size}: shorten it or lower ${what === 'label' ? 'labels.size' : 'labels.chipSize'}`,
    hint: `Shorten the ${what}, lower labels.${what === 'label' ? 'size' : 'chipSize'}, or pick a narrower labels.font.`,
    kind: 'judgement',
  };
}

function pillOverflow(path: string, pill: number, pane: number, size: number): ValidationError {
  return {
    path,
    code: 'label_overflow',
    message: `the label's pill is ${Math.round(pill)}px wide, ${Math.round(pane)}px available (the pane) at size ${size}: shorten it or lower labels.size`,
    hint: 'Shorten the label or lower labels.size: the pill grows with the length of the label.',
    kind: 'judgement',
  };
}

function unmeasured(path: string, font: string): GeometryWarning {
  return {
    path,
    code: 'label_unmeasured',
    message: `the font ${font} could not be loaded, so the copy was not checked against its pill`,
    severity: 'warn',
    approx: true,
    approxReason: 'font',
  };
}

interface Context {
  faces: Faces;
  frame: { w: number; h: number };
  variables: TextVariables;
  metrics: Map<string, Promise<FontMetrics | null>>;
}

function metricsOf(context: Context, file: string): Promise<FontMetrics | null> {
  const known = context.metrics.get(file);

  if (known) return known;

  const pending = context.faces.load(file).then((bytes) => (bytes ? parseFontMetrics(bytes) : null));

  context.metrics.set(file, pending);

  return pending;
}

function knownSize(pane: { size?: [number, number] }): Size | null {
  const [w, h] = pane.size ?? [0, 0];

  return w > 0 && h > 0 ? { w, h } : null;
}

interface Copy {
  what: 'label' | 'chip';
  text: string | undefined;
  size: number;
}

// One label or chip against its pill and pane; the findings it raises are appended to `fit`.
function checkCopy(
  copy: Copy,
  at: { where: string; font: string; pane: number; geometry: ReturnType<typeof paneLabelGeometry> },
  context: { metrics: FontMetrics | null; variables: TextVariables },
  fit: LabelFit
): void {
  const { what, text, size } = copy;
  const { geometry, pane } = at;
  const measured = text ? measure(drawnText(text), size, context.metrics, undefined, context.variables) : null;
  const path = `${at.where}.${what}`;

  if (!measured) return;

  if (!context.metrics) {
    fit.warnings.push(unmeasured(path, at.font));

    return;
  }

  const missing = missingGlyphs(drawnText(text ?? ''), [context.metrics]);

  if (missing.length > 0) fit.warnings.push(glyphMissingWarning(path, missing, [at.font]));

  // The label sits in its pill, which must fit the pane; the chip takes what the pill leaves of the pane.
  const available =
    what === 'label'
      ? Math.min(geometry.width - 2 * geometry.padding, pane - 2 * geometry.padding)
      : pane - geometry.width - geometry.margin;

  if (measured.width > available + TOLERANCE_PX) {
    fit.errors.push(overflow(path, what, measured.width, available, size));

    return;
  }

  // The renderer sizes the pill from an estimate: a long label can draw a pill wider than the pane even
  // when the text itself would fit.
  if (what === 'label' && geometry.width > pane + TOLERANCE_PX) {
    fit.errors.push(pillOverflow(path, geometry.width, pane, size));
  }
}

async function checkLayout(layout: ComparisonLayout, base: string, context: Context): Promise<LabelFit> {
  const fit: LabelFit = { errors: [], warnings: [] };
  const { frame } = context;
  const rects = comparisonRects(layout, frame, comparisonOrientation(layout, layout.panes.map(knownSize), frame));
  const file = labelFontFile(layout.labels?.font, context.faces.staged);
  const metrics = await metricsOf(context, file);
  // A declared face is staged under a stand-in slot (`global.fonts[0]`): findings name its family instead.
  const font = context.faces.staged.find((face) => face.file === file)?.family ?? file;

  for (const [index, pane] of layout.panes.entries()) {
    const geometry = paneLabelGeometry(layout, frame, pane.label);
    const at = { where: `${base}.layout.panes[${index}]`, font, pane: rects[index].w, geometry };
    const inputs = { metrics, variables: context.variables };

    checkCopy({ what: 'label', text: pane.label, size: geometry.size.label }, at, inputs, fit);
    checkCopy({ what: 'chip', text: pane.chip, size: geometry.size.chip }, at, inputs, fit);
  }

  return fit;
}

function comparisonOf(section: unknown): ComparisonLayout | null {
  const layout = bag(section).layout;
  const parsed = ComparisonLayoutSchema.safeParse(layout);

  return parsed.success ? parsed.data : null;
}

// The comparison layouts of one authored section once expanded (a repeat or partial yields several), each with
// the authored path it is addressed at.
function layoutsOf(
  raw: Bag,
  section: unknown,
  index: number,
  options: Pick<LabelFitOptions, 'fields' | 'project' | 'format'>
) {
  const { fields, project } = options;
  const expansion = expandSectionsSafe({ ...raw, sections: [section] }, fields, { project });

  if (!expansion.ok) return refusedOver(expansion.error);

  const resolved = bag(resolveFields(expansion.data, fields, { probe: true }).descriptor);
  const produced = Array.isArray(resolved.sections) ? resolved.sections : [];
  const paths = authoredSectionPaths(raw, section, index, fields, project);

  return produced.flatMap((expanded, k) => {
    // One section at a time, so a patch that removes it leaves the authored paths of the others in place.
    const drawn = formatted({ ...resolved, sections: [expanded] }, options.format).sections;
    const layout = Array.isArray(drawn) && drawn.length > 0 ? comparisonOf(drawn[0]) : null;

    return layout ? [{ layout, base: paths[k] ?? `sections[${index}]` }] : [];
  });
}

// The descriptor in the format the render selects; a format problem is the validator's to report.
function formatted(descriptor: Bag, format: string | undefined): Bag {
  return bag(resolveFormat(descriptor, format).descriptor);
}

// The `global` a render draws with: a merged scope (`"fonts": "{{ house.fonts }}"`) filled from the project, in the
// format the render selects (its orientation sets the canvas).
function renderedGlobal(raw: Bag, options: Pick<LabelFitOptions, 'fields' | 'project' | 'format'>): unknown {
  const expansion = expandSectionsSafe(raw, options.fields, { project: options.project });

  if (!expansion.ok) refusedOver(expansion.error);

  return formatted(expansion.ok ? bag(expansion.data) : raw, options.format).global;
}

// An expansion past the request's budget stops the check (and is its finding); any other failure is the
// validator's to report, so the section is skipped.
function refusedOver(error: { path: string; code: string; message: string; hint?: string }): never[] {
  if (/^partial_(expansion|variables)_too_/.test(error.code)) {
    throw new PartialError(error.path, error.code, error.message, error.hint);
  }

  return [];
}

function budgetError({ path, code, message, hint }: PartialError): ValidationError {
  return { path, code, message, hint: hint ?? '', kind: 'judgement' };
}

function mentionsComparison(raw: Bag): boolean {
  return JSON.stringify([raw.sections, raw.partials]).includes('"comparison"');
}

/**
 * Whether every comparison label and chip of a template fits where the renderer draws it. Repeated sections
 * are measured as they expand (their resolved copy); findings carry the authored path.
 */
export async function labelFit(template: unknown, options: LabelFitOptions): Promise<LabelFit> {
  const raw = bag(template);

  if (!mentionsComparison(raw)) return { errors: [], warnings: [] };

  const authored = Array.isArray(raw.sections) ? (raw.sections as unknown[]) : [];
  // Every expansion of the check shares the request's budget (one for this call outside any request), and runs
  // before the first await, so the budget holds without an async scope.
  const expanded = withinRequest(() => ({
    global: renderedGlobal(raw, options),
    layouts: authored.flatMap((section, index) => layoutsOf(raw, section, index, options)),
  }));

  if (expanded instanceof PartialError) return { errors: [budgetError(expanded)], warnings: [] };

  const { layouts } = expanded;
  const canvas = canvasOfGlobal(bag(expanded.global));
  const context: Context = {
    faces: await templateFaces(expanded.global, options),
    frame: { w: canvas.width, h: canvas.height },
    variables: variablesOf(raw.global),
    metrics: new Map(),
  };
  const checked = await Promise.all(layouts.map(({ layout, base }) => checkLayout(layout, base, context)));

  return {
    errors: checked.flatMap((found) => found.errors),
    warnings: checked.flatMap((found) => found.warnings),
  };
}

export async function labelFitErrors(template: unknown, options: LabelFitOptions): Promise<ValidationError[]> {
  return (await labelFit(template, options)).errors;
}

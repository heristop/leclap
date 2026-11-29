// glyph_missing for HTML layers (Node only): each layer's text against every face the layer loads, the way
// Satori draws it (a character falls back across the loaded faces, and none having it draws a box). The
// template is read as it renders: repeats, partials and merged scopes expanded with the render's values.
// A layer with a face that cannot be loaded is not judged.

import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveFields } from '@/core/fields';
import { parseFontMetrics, type FontMetrics } from '@/core/font-metrics';
import { defaultHtmlFamily } from '@/core/html/html-fonts';
import type { LayerChild } from '@/core/html/html-element';
import { fillHtmlPlaceholders, prepareHtmlLayer } from '@/core/html/html-layer';
import { declaredFontFaces, templateFontSpecs } from '@/core/html/template-fonts';
import { resolveThemeDescriptor } from '@/core/theme/resolve';
import { withFieldDefaults } from '../field-advisories';
import { templateFaces, type Faces, type LabelFitOptions } from '../geometry/label-fit';
import { glyphMissingWarning, missingGlyphs } from '../geometry/missing-glyphs';
import { nodeFontLoader } from '../geometry/node-geometry';
import type { GeometryWarning } from '../geometry/rules';
import { htmlInputs, type HtmlInputUse } from '../html-validation';

type Bag = Record<string, unknown>;

export type GlyphCheckOptions = Omit<LabelFitOptions, 'loadFont'> & { loadFont?: LabelFitOptions['loadFont'] };

interface Context {
  family: string;
  variables: Record<string, string>;
  custom: ReturnType<typeof declaredFontFaces>;
  faces: Faces;
}

function bag(value: unknown): Bag {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Bag) : {};
}

function variablesOf(global: unknown): Record<string, string> {
  const variables = bag(bag(global).variables);

  return Object.fromEntries(
    Object.entries(variables).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value)])
  );
}

function textOf(children: readonly LayerChild[] | undefined): string {
  return (children ?? []).map((child) => (typeof child === 'string' ? child : textOf(child.props.children))).join('');
}

async function metricsOf(file: string, faces: Faces): Promise<FontMetrics | null> {
  const bytes = await faces.load(file);

  return bytes ? parseFontMetrics(bytes) : null;
}

async function layerWarnings({ input, path }: HtmlInputUse, context: Context): Promise<GeometryWarning[]> {
  const html = fillHtmlPlaceholders(
    typeof input.html === 'string' ? input.html : '',
    (name) => context.variables[name]
  );
  const width = typeof input.width === 'number' ? input.width : 0;
  const height = typeof input.height === 'number' ? input.height : 0;
  const css = typeof input.css === 'string' ? input.css : '';
  const prepared = prepareHtmlLayer({ html: html.html, css, width, height }, context.family, context.custom);
  const metrics = await Promise.all(prepared.faces.map((face) => metricsOf(face.file, context.faces)));

  if (metrics.some((face) => face === null)) return [];

  const missing = missingGlyphs(textOf(prepared.element.props.children), metrics as FontMetrics[]);

  if (missing.length === 0) return [];

  const families = [...new Set(prepared.faces.map((face) => face.family))];

  return [glyphMissingWarning(`${path}.html`, missing, families)];
}

/** glyph_missing for every HTML layer with a character none of its fonts can draw. */
export async function nodeGlyphWarnings(
  template: unknown,
  options: GlyphCheckOptions = {}
): Promise<GeometryWarning[]> {
  const expansion = expandSectionsSafe(template, options.fields, { project: options.project });

  if (!expansion.ok) return [];

  const descriptor = resolveFields(expansion.data, options.fields, { probe: true }).descriptor;

  if (htmlInputs(descriptor).length === 0) return [];

  const resolved = resolveThemeDescriptor(withFieldDefaults(descriptor) as never) as Bag;
  const loadFont = options.loadFont ?? nodeFontLoader();
  const context: Context = {
    family: defaultHtmlFamily(resolved.global),
    variables: variablesOf(resolved.global),
    custom: declaredFontFaces(templateFontSpecs(resolved.global)),
    faces: await templateFaces(resolved.global, { ...options, loadFont }),
  };
  const found = await Promise.all(htmlInputs(resolved).map((use) => layerWarnings(use, context)));

  return found.flat();
}

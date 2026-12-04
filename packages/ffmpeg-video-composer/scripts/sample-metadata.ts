import { sampleFontAssets } from './sample-font-assets';
import { contentBound, type ContentBound } from './sample-content-bound';
import { findFont } from '../src/core/fonts';
import { isToggleSpec, TOGGLE_OFF, TOGGLE_ON } from '../src/core/fields/toggle-field';
import type { Section, TemplateDescriptor } from '../src/schemas/template.schemas';
import type {
  SampleAsset,
  SampleEffect,
  SampleFormField,
  SampleProjectVideo,
  SampleRequirements,
  SampleVariable,
} from '../src/samples/types';

const runtimeVariables = new Set(['transitionDuration', 'transitionStartTime']);
type Content = Pick<TemplateDescriptor, 'global' | 'sections'>;

function walk(
  node: unknown,
  visit: (value: string, path: string, key: string, parent: Record<string, unknown>) => void,
  path = ''
): void {
  if (Array.isArray(node)) {
    for (const [index, value] of node.entries()) walk(value, visit, `${path}[${index}]`);

    return;
  }

  if (node === null || typeof node !== 'object') return;
  const parent = node as Record<string, unknown>;

  for (const [key, value] of Object.entries(parent)) {
    const location = path ? `${path}.${key}` : key;

    if (typeof value === 'string') {
      visit(value, location, key, parent);
      continue;
    }
    walk(value, visit, location);
  }
}

function tokens(value: string): Array<{ token: string; name: string }> {
  return Array.from(value.matchAll(/\{\{\s*([^{}]+?)\s*\}\}|(?<!\{)\{([A-Za-z_][\w.-]*)\}(?!\})/g), (match) => ({
    token: match[0],
    name: (match[1] || match[2]).trim(),
  }));
}

function projectVideos(sections: Section[]): SampleProjectVideo[] {
  return sections
    .filter((section) => section.type === 'project_video')
    .map((section) => {
      const options = section.options ?? {};

      return {
        name: section.name,
        duration: options.duration,
        title: section.title,
        description: section.description,
        captureMode: options.captureMode,
        allowedCaptureModes: options.allowedCaptureModes,
        framingGuide: options.framingGuide,
        forceAspectRatio: options.forceAspectRatio,
        forceOriginalAspectRatio: options.forceOriginalAspectRatio,
        speed: options.speed,
        muteSection: options.muteSection,
      };
    });
}

function formFields(content: Content): SampleFormField[] {
  return (content.sections ?? []).flatMap((section) => {
    if (section.type !== 'form') return [];

    return (section.options?.fields ?? []).map((field) => ({
      section: section.name,
      ...field,
      default: content.global?.variables?.[field.name],
    }));
  });
}

function effects(sections: Section[]): SampleEffect[] {
  const result: SampleEffect[] = [];

  for (const section of sections) {
    if (section.type !== 'effect') continue;
    const { id, version } = section.effect;
    const existing = result.find((effect) => effect.id === id && effect.version === version);

    if (existing) {
      existing.sections.push(section.name);
      continue;
    }
    result.push({ id, version, sections: [section.name], customCatalog: true });
  }

  return result;
}

function variableSource(name: string, fields: Set<string>): SampleVariable['source'] {
  if (fields.has(name)) return 'form';

  if (runtimeVariables.has(name) || /^color\d+$/.test(name)) return 'runtime';

  return 'placeholder';
}

// The declared fields (global.fields, a record or a list of named fields): a content file supplies them.
function declaredFieldNames(content: Content): string[] {
  const fields: unknown = content.global?.fields;

  if (Array.isArray(fields)) return fields.map((field: { name: string }) => field.name);

  return fields && typeof fields === 'object' ? Object.keys(fields) : [];
}

// Values the engine fills itself, never global.variables: `{{ project.* }}` (leclap.config.json), `{{ poster.* }}`
// (the poster footer), a declared field, a scope's own keys, and every token of a scope default.
function engineFilled(content: Content, bound: ContentBound): (name: string, path: string) => boolean {
  const roots = new Set([...declaredFieldNames(content), ...Object.keys(content.global?.scopes ?? {}), ...bound.names]);

  return (name, path) =>
    path.startsWith('global.scopes.') || /^(?:project|poster)\./.test(name) || roots.has(name.split('.')[0]);
}

function variables(content: Content, fields: SampleFormField[], bound: ContentBound): SampleVariable[] {
  const names = new Set(fields.map(({ name }) => name));
  const filled = engineFilled(content, bound);
  const result = new Map<string, SampleVariable>(
    Object.entries(content.global?.variables ?? {}).map(([name, value]) => [
      name,
      { name, default: value, placeholders: [], source: names.has(name) ? 'form' : 'global' },
    ])
  );
  walk(content, (value, path) => {
    for (const { name, token } of tokens(value)) {
      if (filled(name, path)) continue;

      const variable = result.get(name) ?? { name, placeholders: [], source: variableSource(name, names) };

      if (!variable.placeholders.includes(token)) variable.placeholders.push(token);
      result.set(name, variable);
    }
  });

  return [...result.values()];
}

function urlKind(value: string, path: string, parent: Record<string, unknown>): SampleAsset['kind'] {
  if (path.includes('.music.')) return 'music';

  if (path.includes('.watermark.') || parent.type === 'image' || /\.(?:png|jpe?g)$/i.test(value)) return 'image';

  return 'animation';
}

function assetKind(
  value: string,
  path: string,
  key: string,
  parent: Record<string, unknown>
): SampleAsset['kind'] | undefined {
  if (path.includes('.effect.assets.')) return 'effect-asset';

  switch (key) {
    case 'font':
      return findFont(value) ? undefined : 'font';
    case 'fontfile':
      return 'font';
    case 'videoUrl':
      return 'video';
    case 'pictureUrl':
    case 'backgroundUrl':
    case 'logoUrl':
      return 'image';
    case 'url':
      return urlKind(value, path, parent);
    default:
      break;
  }

  if (
    path.startsWith('global.variables.') &&
    /\.(?:ttf|otf|mp4|webm|mp3|wav|png|jpe?g|webp|apng|gif|cube)$/i.test(value)
  ) {
    return /\.(?:ttf|otf)$/i.test(value) ? 'font' : 'asset';
  }

  return undefined;
}

// A scope default names its file through the project or the content (`{{ project.brand.logo }}`); the default of a
// partial variable bound to content (the capture of a viewport) is a stand-in, not an asset.
function engineNamed(reference: string, path: string, bound: ContentBound): boolean {
  return path.startsWith('global.scopes.') || bound.defaults.has(reference);
}

function assets(content: Content, bound: ContentBound): SampleAsset[] {
  const result: SampleAsset[] = [];
  walk(content, (reference, path, key, parent) => {
    if (engineNamed(reference, path, bound)) return;

    const matches = tokens(reference);
    const defaultValue =
      matches.length === 1 && matches[0].token === reference ? content.global?.variables?.[matches[0].name] : undefined;
    const resolved = typeof defaultValue === 'string' ? defaultValue : reference;
    const kind = assetKind(resolved, path, key, parent);
    // Inline generated panels/data URLs are self-contained, not external media requirements.
    if (!kind || resolved.startsWith('panel:') || resolved.startsWith('data:')) return;
    result.push({ kind, reference, path, default: defaultValue });
  });
  const global = content.global;

  if (global?.musicEnabled !== false && global?.music && !global.music.url) {
    result.push({ kind: 'music', reference: global.music.name, path: 'global.music.name' });
  }

  return result;
}

// A toggle field (src/core/fields/toggle-field.ts: an `on`/`off` enum with an `on` or `off` default, read by
// `"$when": "<field>=on"`) gates an optional part: it has a value already, so a content file need not supply it.
// Toggle name to its default.
function declaredToggles(content: Content): Map<string, string> {
  const fields: unknown = content.global?.fields;
  const entries: [string, unknown][] = Array.isArray(fields)
    ? fields.filter(isToggleSpec).map((field: { name: string }) => [field.name, field])
    : Object.entries(fields && typeof fields === 'object' ? fields : {});

  return new Map(
    entries.flatMap(([name, spec]) => (isToggleSpec(spec) ? [[name, (spec as { default: string }).default]] : []))
  );
}

const GENERIC_SETUP =
  'Supply project_video clips by section name (userVideoPaths), customize form fields (fields) and global.variables, then validate the descriptor before rendering.';

// What a template asks for besides its declared fields: form fields, or variables a form or a placeholder fills.
function asksForForm(requirements: Omit<SampleRequirements, 'setup'>): boolean {
  return (
    requirements.formFields.length > 0 ||
    requirements.variables.some(({ source }) => source === 'form' || source === 'placeholder')
  );
}

// The steps that say which inputs to supply: the declared fields that need a value, the form fields and
// variables, the optional toggles, and the clips.
function inputSteps(
  requirements: Omit<SampleRequirements, 'setup'>,
  declared: string[],
  toggles: ReadonlyMap<string, string>
): string[] {
  if (declared.length === 0) return [GENERIC_SETUP];

  // A declared field a form section also asks for is filled through the form step below.
  const asked = new Set(requirements.formFields.map(({ name }) => name));
  const needed = declared.filter((name) => !toggles.has(name) && !asked.has(name));
  const optional = declared.filter((name) => toggles.has(name));
  const clips = requirements.projectVideos.map((clip) => clip.name);
  const steps: string[] = [];

  if (needed.length > 0) {
    steps.push(
      `Supply the declared fields (global.fields) as field values, in a content file for the CLI (leclap render <id> --content content.json) or as fields: ${needed.join(', ')}. The {{ project.* }} values come from leclap.config.json (project). Validate them with the template before rendering.`
    );
  }

  if (asksForForm(requirements)) {
    steps.push('Customize form fields (fields) and global.variables, then validate the descriptor before rendering.');
  }

  const included = optional.filter((name) => toggles.get(name) === TOGGLE_ON);
  const left = optional.filter((name) => toggles.get(name) === TOGGLE_OFF);

  if (included.length > 0) {
    steps.push(
      `Optional parts are toggle fields, on by default: ${included.join(', ')}. Set one to off (leclap render <id> --field ${included[0]}=off) to leave its part out.`
    );
  }

  if (left.length > 0) {
    steps.push(
      `Optional parts are toggle fields, off by default: ${left.join(', ')}. Set one to on (leclap render <id> --field ${left[0]}=on) to include its part.`
    );
  }

  // The field step replaces the generic one; a template that also records clips still needs them.
  if (clips.length > 0) {
    steps.push(
      `Supply the project_video clips by section name (userVideoPaths; leclap render <id> --video <name>=<file>): ${clips.join(', ')}.`
    );
  }

  return steps;
}

function setup(
  requirements: Omit<SampleRequirements, 'setup'>,
  declared: string[],
  toggles: ReadonlyMap<string, string> = new Map()
): string[] {
  const result = inputSteps(requirements, declared, toggles);

  if (requirements.assets.length > 0) {
    result.push(
      'Preview media is not included. Supply or replace the listed authored asset references; relative references remain unchanged and must resolve in your configured assets/media directory.'
    );
  }

  if (requirements.assets.some((asset) => asset.source === 'preset')) {
    result.push(
      'Font assets marked source=preset are effective engine-resolved filenames from text presets and authored font overrides. Supply these font files; family-based font references also include their family, weight and style for resolution.'
    );
  }

  if (requirements.effects.length === 0) {
    result.push(
      'Render with an available FFmpeg backend: Node/system FFmpeg, browser/WASM, or the on-device engine. Provide the fonts and media used by the descriptor.'
    );

    return result;
  }
  result.push(
    'Registered effects need a host that supplies an EffectRenderer and resolves each effect section to a rendered clip before composition; the CLI and MCP do not render effect sections.'
  );
  const custom = requirements.effects.filter((effect) => effect.customCatalog);

  if (custom.length > 0) {
    result.push(
      `Register ${custom.map(({ id, version }) => `${id}@${version}`).join(', ')} in the host's effect catalog; no catalog is bundled.`
    );
  }
  result.push(
    'Provide the effect assets the host resolves. Browser/native hosts must resolve effect sections to rendered clips before FFmpeg composition.'
  );

  return result;
}

/**
 * Derive input requirements from validated, expanded sections without modifying the export descriptor. `authored`
 * is the descriptor before expansion, which tells what a repeat item or a field fills (default: `template`).
 */
export function sampleRequirements(
  template: TemplateDescriptor,
  authored: TemplateDescriptor = template
): SampleRequirements {
  const bound = contentBound(authored);
  const content = { global: template.global, sections: template.sections };
  const fields = formFields(content);
  const requirements = {
    projectVideos: projectVideos(template.sections ?? []),
    formFields: fields,
    variables: variables(content, fields, bound),
    assets: [...assets(content, bound), ...sampleFontAssets(template)],
    effects: effects(template.sections ?? []),
  };

  return { ...requirements, setup: setup(requirements, declaredFieldNames(content), declaredToggles(content)) };
}

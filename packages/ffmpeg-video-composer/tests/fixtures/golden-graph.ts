import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect } from 'vitest';
import { compile, container, loadConfig } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type { RenderManifest } from '@/core/determinism/manifest';
import type AbstractFFmpeg from '@/platform/ffmpeg/AbstractFFmpeg';
import { DryRunFFmpeg } from './dry-run-ffmpeg';
import { testBuildDir } from './build-dir';

// The dry-run compile behind the filtergraph goldens: the exact, normalized FFmpeg command set a bundled
// template compiles to, per platform profile, with no FFmpeg run (see DryRunFFmpeg). Music is disabled: the
// Node music adapter spawns FFmpeg itself to loop the track, outside the adapter seam this harness replaces.

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');
const libDir = path.resolve(repoRoot, 'packages/leclap-creative-kit/src/library');

export const templatesDir = path.resolve(repoRoot, 'packages/leclap-creative-kit/src/templates');

export const FIELDS: Readonly<Record<string, string>> = {
  form_1_name: 'Alex',
  form_1_lastname: 'Rivera',
  form_1_firstname: 'Alex',
  form_1_job: 'Designer',
  form_1_title: 'Designer',
  form_1_question: 'What drives you',
  form_1_quote: 'Make it count',
  form_1_headline: 'We did it',
  form_1_tagline: 'Made for everyday rituals',
  form_1_price: 'From EUR 24',
  form_1_app: 'LeClap',
  form_1_promise: 'Your story in motion',
  form_1_feature: 'Build your next scene',
  form_1_topic: 'Move your caption',
  form_1_step: 'Drag the text into place',
  form_1_subtitle: 'Made for everyday rituals',
  form_1_cta: 'Create your first video',
  form_1_scene1: 'Morning',
  form_1_scene2: 'Coffee',
  form_1_scene3: 'Work',
  optionA1: 'Tea',
  optionB1: 'Coffee',
  optionA2: 'Beach',
  optionB2: 'Mountains',
  optionA3: 'Cats',
  optionB3: 'Dogs',
};

export const PROFILES = {
  node: {},
  device: { codecConfig: { videoCodec: 'libopenh264' } },
} as const;

export type GoldenProfile = keyof typeof PROFILES;

export const TEMPLATE_IDS = fs
  .readdirSync(templatesDir)
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.replace(/\.json$/, ''))
  .sort();

export function readTemplate(id: string): TemplateDescriptor {
  return JSON.parse(fs.readFileSync(path.resolve(templatesDir, `${id}.json`), 'utf8')) as TemplateDescriptor;
}

const partialsDir = path.resolve(repoRoot, 'packages/leclap-creative-kit/src/partials');

/**
 * `template` with the creative-kit partials as its registry, the way the apps render it. The goldens compile
 * without it: there a registered partial ref (the logo sting, a flash card) does not expand and is skipped.
 */
export function withKitPartials(template: TemplateDescriptor): TemplateDescriptor {
  const partials = fs
    .readdirSync(partialsDir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => ({
      id: file.replace(/\.json$/, ''),
      ...JSON.parse(fs.readFileSync(path.resolve(partialsDir, file), 'utf8')),
    }));

  return { ...template, partials } as TemplateDescriptor;
}

let buildDir = testBuildDir('golden-graph');

/** Swaps the real FFmpeg adapter for the dry run around the calling suite; `suite` names its build dir. */
export function withDryRunFFmpeg(suite: string): void {
  let realAdapter: AbstractFFmpeg;

  buildDir = testBuildDir(suite);

  beforeAll(async () => {
    // loadConfig initializes the platform; then swap the real adapter for the dry run.
    await loadConfig(path.resolve(templatesDir, `${TEMPLATE_IDS[0]}.json`));
    realAdapter = container.resolve<AbstractFFmpeg>('ffmpegAdapter');
    container.registerInstance('ffmpegAdapter', new DryRunFFmpeg());
  });

  afterAll(() => {
    container.registerInstance('ffmpegAdapter', realAdapter);
  });
}

/** The command set `raw` compiles to under `profile`, with `fields` as the render's answers. */
export async function compiledDescriptorGraph(
  raw: TemplateDescriptor,
  profile: GoldenProfile,
  fields: Readonly<Record<string, string>>,
  label = 'template',
  overrides: Readonly<Record<string, unknown>> = {}
): Promise<string> {
  const descriptor = { ...raw, global: { ...raw.global, musicEnabled: false } } as TemplateDescriptor;
  const userVideoPaths: Record<string, string> = {};

  for (const section of raw.sections ?? []) {
    if (section.type === 'project_video') userVideoPaths[section.name] = `/media/${section.name}.mp4`;
  }

  const config = {
    buildDir,
    assetsDir: libDir,
    currentLocale: 'en',
    fields,
    userVideoPaths,
    audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
    videoConfig: { orientation: raw.global?.orientation ?? 'landscape', scale: '1280:720' },
    skipValidation: true,
    ...PROFILES[profile],
    ...overrides,
  } as unknown as ProjectConfig;

  let manifest: RenderManifest | undefined;
  const output = await compile(config, descriptor, { onManifest: (m) => (manifest = m) });

  expect(output, `${label} should compile`).not.toBeNull();

  return `${(manifest as RenderManifest).graph.commands.join('\n')}\n`;
}

/**
 * The command set the bundled template `id` compiles to, with FIELDS plus `extraFields` as the answers;
 * `overrides` are merged into the project config (a `format`, for instance).
 */
export function compiledGraph(
  id: string,
  profile: GoldenProfile,
  extraFields: Readonly<Record<string, string>> = {},
  overrides: Readonly<Record<string, unknown>> = {}
): Promise<string> {
  return compiledDescriptorGraph(readTemplate(id), profile, { ...FIELDS, ...extraFields }, id, overrides);
}

import 'reflect-metadata';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDescriptor } from '../../../examples/showcase/load-descriptor';
import { TemplateValidator } from '../src/services/TemplateValidator';
import { expandSectionsSafe } from '../src/core/expand-sections';
import { SAMPLE_CATEGORIES, type SampleCategory, type SampleDetail } from '../src/samples/types';
import { sampleRequirements } from './sample-metadata';

interface CatalogSample {
  id: string;
  title: string;
  description: string;
  category: SampleCategory;
  source: string;
  section?: string;
}

const root = fileURLToPath(new URL('../../../', import.meta.url));
const output = path.join(root, 'packages/ffmpeg-video-composer/src/samples/generated.json');
const validator = new TemplateValidator();

// Templates packaged for `leclap render <id>` that are not showcase entries: they need a content file to
// render, so they have no preview and no page on the site (scripts/packaged-templates.json).
const packagedList = path.join(root, 'packages/ffmpeg-video-composer/scripts/packaged-templates.json');

async function buildSample(sample: CatalogSample, showcased: boolean): Promise<SampleDetail> {
  const template = await loadDescriptor(root, sample);
  const result = validator.validateTemplate(template);

  if (!result.success) throw new Error(`${sample.id}: ${JSON.stringify(result.errors)}`);
  // Expanded as a render expands it (repeats, pre-filled ref variables, partials), without values.
  const expansion = expandSectionsSafe(template);

  if (!expansion.ok) throw new Error(`${sample.id}: ${expansion.error.message}`);

  const requirements = sampleRequirements(expansion.data as typeof template);

  return {
    ...sample,
    orientation: template.global?.orientation ?? 'landscape',
    ...(template.global?.resolution ? { resolution: template.global.resolution } : {}),
    backend: requirements.effects.length > 0 ? 'remotion' : 'native',
    creativeDirection: template.meta?.creativeDirection,
    ...(showcased && {
      showcasePath: `/showcase?sample=${sample.id}`,
      preview: {
        video: `/videos/showcase/${sample.id}.mp4`,
        poster: `/videos/showcase/${sample.id}.webp`,
        template: `/videos/showcase/${sample.id}.json`,
      },
    }),
    requirements,
    template,
  };
}

async function generate(): Promise<void> {
  const catalog: { schemaVersion: number; samples: CatalogSample[] } = JSON.parse(
    await fs.readFile(path.join(root, 'examples/showcase/catalog.json'), 'utf8')
  );
  const packaged: { templates: CatalogSample[] } = JSON.parse(await fs.readFile(packagedList, 'utf8'));
  const ids = new Set<string>();

  for (const sample of [...catalog.samples, ...packaged.templates]) {
    if (ids.has(sample.id)) throw new Error(`Duplicate sample ID: ${sample.id}`);

    if (!SAMPLE_CATEGORIES.includes(sample.category)) {
      throw new Error(`Invalid category for ${sample.id}: ${sample.category}`);
    }
    ids.add(sample.id);
  }
  const samples = await Promise.all([
    ...catalog.samples.map((sample) => buildSample(sample, true)),
    ...packaged.templates.map((sample) => buildSample(sample, false)),
  ]);

  if (process.argv.includes('--check')) {
    const current = JSON.parse(await fs.readFile(output, 'utf8'));
    // Formatting can be applied by vp; compare canonical JSON rather than whitespace.
    if (JSON.stringify(current) !== JSON.stringify(samples)) {
      throw new Error(
        'Packaged samples are stale. Run pnpm --filter ffmpeg-video-composer generate:samples and commit the generated registry.'
      );
    }
    console.log(`Packaged samples are fresh (${samples.length} entries).`);

    return;
  }
  await fs.writeFile(output, `${JSON.stringify(samples, null, 2)}\n`);
  console.log(`Generated ${samples.length} packaged samples.`);
}

await generate();

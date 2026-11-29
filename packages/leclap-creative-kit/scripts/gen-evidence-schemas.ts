#!/usr/bin/env node
// Generate the JSON Schemas shipped with the evidence template (src/templates/evidence/), from what validates
// the files:
//   - evidence.config.schema.json: leclap.config.json, its typed `evidence` block included (ProjectFileSchema);
//   - evidence.content.schema.json: the content file of one render (the template's declared fields and every
//     key of the `evidence` block, which a content file may override).
// Re-run after editing the evidence schema in the engine or the fields of the template (the engine dist must be
// built first):
//
//   pnpm --filter @leclap/creative-kit gen:evidence-schemas
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentJsonSchema, projectFileJsonSchema } from 'ffmpeg-video-composer';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../src/templates/evidence');
const template: unknown = JSON.parse(readFileSync(path.join(outDir, 'evidence.json'), 'utf8'));

const files: Record<string, unknown> = {
  'evidence.config.schema.json': projectFileJsonSchema(),
  'evidence.content.schema.json': contentJsonSchema(template),
};

for (const [file, schema] of Object.entries(files)) {
  writeFileSync(path.join(outDir, file), `${JSON.stringify(schema, null, 2)}\n`);
  console.log(`Wrote ${path.relative(process.cwd(), path.join(outDir, file))}`);
}

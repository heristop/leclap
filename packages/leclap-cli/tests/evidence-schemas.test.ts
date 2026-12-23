import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE = path.resolve(here, '..');
// The one generated copy (pnpm --filter @leclap/creative-kit gen:evidence-schemas, kept fresh by a kit test).
const SOURCE = path.resolve(PACKAGE, '../leclap-creative-kit/src/templates/evidence');
const SCHEMAS = ['evidence.config.schema.json', 'evidence.content.schema.json'];

function read(file: string): string | null {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

// A consumer repository writes `"$schema": "./node_modules/@leclap/cli/schemas/<file>"`: the files must be in
// the published package, and they are the build's copy of the generated ones, never a second hand-kept text.
// Requires `pnpm build` first, like cli-bundle.test.ts.
describe('evidence JSON Schemas in the published package', () => {
  it.each(SCHEMAS)('ships schemas/%s as the build copied it from the generated source', (file) => {
    const shipped = read(path.join(PACKAGE, 'schemas', file));

    expect(shipped === null ? `schemas/${file} is missing` : 'present').toBe('present');
    expect(shipped).toBe(read(path.join(SOURCE, file)));
  });

  it('publishes the schemas directory and lets a tool resolve a schema by package path', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE, 'package.json'), 'utf8')) as {
      files: string[];
      exports?: Record<string, string>;
    };

    expect(pkg.files).toContain('schemas');
    expect(pkg.exports?.['./schemas/*.json']).toBe('./schemas/*.json');
  });

  it('is not committed: the build writes it', () => {
    const ignore = fs.readFileSync(path.resolve(PACKAGE, '../../.gitignore'), 'utf8');

    expect(ignore.split('\n')).toContain('packages/leclap-cli/schemas/');
  });
});

interface SchemaNode {
  properties?: Record<string, SchemaNode | undefined>;
  items?: SchemaNode;
  [key: string]: unknown;
}

describe('evidence content schema: viewport mode', () => {
  it('accepts one side and a mode in the generated content schema', () => {
    const schema: SchemaNode = JSON.parse(read(path.join(SOURCE, 'evidence.content.schema.json')) ?? '{}');
    const viewport = schema.properties?.viewports?.items?.properties;

    expect(viewport?.sides).toMatchObject({ minItems: 1, maxItems: 2 });
    expect(viewport?.mode).toMatchObject({ enum: ['compare', 'walkthrough'] });
    expect(viewport?.steps).toMatchObject({ maxItems: 12 });
  });

  it('takes reveal side-by-side, sequence or wipe on a viewport, and refuses slide', () => {
    const schema: SchemaNode = JSON.parse(read(path.join(SOURCE, 'evidence.content.schema.json')) ?? '{}');
    const viewport = schema.properties?.viewports?.items?.properties;

    expect(viewport?.reveal).toMatchObject({ enum: ['side-by-side', 'sequence', 'wipe'], default: 'side-by-side' });
    expect(JSON.stringify(viewport?.reveal)).not.toContain('slide"');
  });

  it('takes wipeFrom on a viewport, and the wipe look in the motion block of the config schema', () => {
    const content: SchemaNode = JSON.parse(read(path.join(SOURCE, 'evidence.content.schema.json')) ?? '{}');
    const config = read(path.join(SOURCE, 'evidence.config.schema.json')) ?? '';

    expect(content.properties?.viewports?.items?.properties?.wipeFrom).toMatchObject({
      enum: ['right', 'left', 'top', 'bottom'],
    });
    expect(config).toContain(String.raw`"description": "The wipe of a viewport with reveal \"wipe\"`);
  });
});

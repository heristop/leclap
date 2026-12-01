import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { templateDescriptorJsonSchema } from '@/schemas/template.schemas';

// docs/template-descriptor.schema.json is generated from the zod source (`pnpm generate:schema`) and consumed
// by editors and agents, so a schema edit that skips the regeneration leaves them reading a stale contract.
const committed = JSON.parse(
  readFileSync(new URL('../../../docs/template-descriptor.schema.json', import.meta.url), 'utf8')
);

describe('docs/template-descriptor.schema.json', () => {
  it('matches the schema it is generated from', () => {
    expect(committed).toEqual(JSON.parse(JSON.stringify(templateDescriptorJsonSchema)));
  });

  it('documents global.resolution with its three values', () => {
    const resolution = committed.properties.global.properties.resolution;

    expect(resolution.enum).toEqual(['720p', '1080p', '4k']);
  });
});

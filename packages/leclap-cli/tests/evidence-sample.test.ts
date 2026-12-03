import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { resolveTemplateRef } from '../src/template-ref.js';

// `leclap render evidence`: the three evidence templates are packaged, their partials embedded.
describe('the packaged evidence templates', () => {
  it.each(['evidence', 'evidence-dark', 'evidence-house'])('resolves %s by id', async (id) => {
    const found = await resolveTemplateRef(id, os.tmpdir());

    expect(found).toMatchObject({ id });
    expect(found.path).toBeUndefined();
    const embedded = (found.template as { partials?: Array<{ id: string }> }).partials ?? [];

    expect(embedded.map((partial) => partial.id).sort()).toEqual([
      'evidence-cards',
      'evidence-comparison',
      'evidence-synthesis',
      'evidence-walkthrough',
      'logo-bumper',
    ]);
    expect(found.template.global).toMatchObject({ scopes: { evidence: { project: 'evidence' } } });
  });
});

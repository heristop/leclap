import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

describe('evidence CI examples', () => {
  it('keeps hashFiles out of the GitHub job condition, where Actions refuses it', () => {
    const workflow = read('examples/evidence-ci/github-actions.yml');

    expect(workflow).not.toMatch(/if:.*hashFiles/);
    expect(workflow).not.toMatch(/^    if:/m);
  });

  it('attaches on GitLab with leclap attach, not a copied script', () => {
    const workflow = read('examples/evidence-ci/gitlab-ci.yml');

    expect(workflow).toContain('npx leclap attach gitlab --url out/evidence.mp4');
    expect(workflow).not.toContain('attach-gitlab.mjs');
  });
});

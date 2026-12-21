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

    expect(workflow).toContain('npx --no leclap attach gitlab --url out/evidence.mp4');
    expect(workflow).not.toContain('attach-gitlab.mjs');
  });

  it('runs leclap from the project dependencies, with no version anywhere', () => {
    for (const file of [
      'examples/evidence-ci/github-actions.yml',
      'examples/evidence-ci/gitlab-ci.yml',
      'examples/evidence-ci/README.md',
    ]) {
      const text = read(file);

      expect(text).not.toMatch(/@leclap\/cli@\d/);
      expect(text).not.toContain('LECLAP_CLI');
      expect(text).not.toMatch(/npx -y "?\$/);
    }

    for (const file of ['examples/evidence-ci/github-actions.yml', 'examples/evidence-ci/gitlab-ci.yml']) {
      const workflow = read(file);

      expect(workflow).toMatch(/npm ci/);
      expect(workflow).toMatch(/npx --no leclap validate evidence /);
      expect(workflow).not.toMatch(/npx -y/);
    }
  });

  it('never runs a bare npx leclap: --no keeps npx from downloading a package of that name', () => {
    for (const file of [
      'examples/evidence-ci/github-actions.yml',
      'examples/evidence-ci/gitlab-ci.yml',
      'examples/evidence-ci/README.md',
      'docs/evidence-video.md',
      'packages/leclap-cli/README.md',
    ]) {
      expect(read(file), file).not.toMatch(/npx leclap/);
    }
  });

  it('keeps the zero-install fallback as a note in the README', () => {
    const readme = read('examples/evidence-ci/README.md');

    expect(readme).toContain('npx -y @leclap/cli@<version>');
    expect(readme).toContain('--no-save-dev');
  });
});

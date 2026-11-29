import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { RenderManifest } from '@/core/determinism/manifest';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

// The kinetic cards of the evidence partial take their headline from an escaping partial, whose escaping covers
// markup only: the copy reaches drawtext raw. Copy hostile to the filtergraph and to drawtext's own expansion is
// drawn as written, letter for letter, and the render still succeeds.

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');
const buildDir = testBuildDir('evidence-kinetic-copy');
const HOSTILE = "50% : 'OK' %{pts} [x];y, {{x}}";

const cards = {
  id: 'evidence-cards',
  ...JSON.parse(fs.readFileSync(path.join(kit, 'partials/evidence-cards.json'), 'utf8')),
};

describe('evidence kinetic cards: hostile copy', () => {
  afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

  it('draws the headline literally and renders', async () => {
    const template = {
      partials: [cards],
      global: { orientation: 'landscape', musicEnabled: false, fps: 10, transition: { type: 'cut' } },
      sections: [
        {
          type: 'partial',
          ref: 'evidence-cards',
          variables: { cardStyle: 'kinetic', outro: false, introDuration: 1.5, headline: HOSTILE, headlineLines: 2 },
        },
      ],
    };
    const config = { buildDir, assetsDir: path.join(kit, 'library'), currentLocale: 'en' };
    let manifest: RenderManifest | undefined;

    await fs.promises.mkdir(buildDir, { recursive: true });

    const output = await compile(config as unknown as ProjectConfig, template as unknown as TemplateDescriptor, {
      onManifest: (m) => (manifest = m),
    });

    expect(output).not.toBeNull();

    const graph = manifest?.graph.commands.join('\n') ?? '';
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-count_frames',
      '-show_entries',
      'stream=nb_read_frames',
      '-of',
      'csv=p=0',
      output as string,
    ]);

    expect(Number(stdout.trim().split('\n')[0])).toBeGreaterThan(10);
    // drawtext expands %{...}: the percent signs are escaped, so they are drawn, not evaluated.
    expect(graph).toContain(String.raw`text='\\\%{pts}'`);
    expect(graph).toContain(String.raw`text='50\\\%'`);
    expect(graph).not.toMatch(/text='%\{pts\}'/);
    // The rest reaches drawtext word for word: placeholders stay text, graph punctuation stays inside the quotes,
    // and straight quotes become typographic ones (drawtext's own quoting cannot carry a straight one).
    expect(graph).toContain("text='{{x}}'");
    expect(graph).toContain("text='[x];y,'");
    expect(graph).toContain("text='’OK’'");
  }, 300_000);
});

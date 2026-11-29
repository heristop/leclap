import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readRenderOptions, rereadEachPass } from '../src/render-options';

// `leclap render --watch`: each pass reads the template, the content file and leclap.config.json again, so a
// pass never mixes the new version of one with the old version of another.
const mode = { quiet: true, json: false, verbose: false, watch: true, manifest: false };

describe('render options of a watch pass', () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-render-options-')));
    vi.spyOn(process, 'cwd').mockReturnValue(tmp);
    await fs.writeFile(
      path.join(tmp, 'template.json'),
      JSON.stringify({
        global: { fields: { ticket: { type: 'text' } } },
        sections: [{ name: 'a', type: 'color_background', options: { duration: 2 } }],
      })
    );
    await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify({ ticket: 'SHOP-1' }));
    await fs.writeFile(path.join(tmp, 'leclap.config.json'), JSON.stringify({ project: { name: 'one' } }));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const args = { template: 'template.json', content: 'content.json' };

  it('reads the content file and the project file again on every pass, and watches both', async () => {
    const first = await readRenderOptions({ args, rawArgs: [], mode });

    expect(first.projectConfig.fields).toMatchObject({ ticket: 'SHOP-1' });
    expect(first.projectConfig.project).toMatchObject({ name: 'one' });
    expect(first.watchFiles).toEqual([path.join(tmp, 'content.json'), path.join(tmp, 'leclap.config.json')]);

    await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify({ ticket: 'SHOP-2' }));
    await fs.writeFile(path.join(tmp, 'leclap.config.json'), JSON.stringify({ project: { name: 'two' } }));

    const seen: Array<Record<string, unknown> | undefined> = [];
    const pass = rereadEachPass(first, async (fresh) => {
      seen.push(fresh.projectConfig.fields as Record<string, unknown>, fresh.projectConfig.project);
      fresh.qc = { verified: true, content: false, findings: [] } as never;

      return 'out.mp4';
    });

    await pass({});

    expect(seen).toEqual([expect.objectContaining({ ticket: 'SHOP-2' }), expect.objectContaining({ name: 'two' })]);
    expect(first.qc).toMatchObject({ verified: true });
  });
});

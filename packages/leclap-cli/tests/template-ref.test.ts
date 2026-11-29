import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveTemplateRef } from '../src/template-ref.js';

describe('resolveTemplateRef', () => {
  let dir: string;

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-ref-'));
    // A file named like a packaged id, and an ordinary template file.
    await fs.writeFile(path.join(dir, 'web-app-promo'), JSON.stringify({ meta: { name: 'mine' }, sections: [] }));
    await fs.writeFile(path.join(dir, 'video.json'), JSON.stringify({ meta: { name: 'file' }, sections: [] }));
  });

  afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('prefers an existing file over a sample id', async () => {
    const found = await resolveTemplateRef('web-app-promo', dir);

    expect(found.path).toBe(path.join(dir, 'web-app-promo'));
    expect(found.id).toBeUndefined();
    expect(found.template.meta).toEqual({ name: 'mine' });
  });

  it('reads a template file relative to the working directory', async () => {
    const found = await resolveTemplateRef('video.json', dir);

    expect(found).toMatchObject({ path: path.join(dir, 'video.json'), template: { meta: { name: 'file' } } });
  });

  it('resolves a packaged id', async () => {
    const found = await resolveTemplateRef('web-app-promo', os.tmpdir());

    expect(found.id).toBe('web-app-promo');
    expect(found.path).toBeUndefined();
    expect(found.template.sections?.length).toBeGreaterThan(0);
  });

  it('hands out a copy of a packaged template, never the registry entry', async () => {
    const first = await resolveTemplateRef('web-app-promo', os.tmpdir());

    first.template.sections = [];

    expect((await resolveTemplateRef('web-app-promo', os.tmpdir())).template.sections?.length).toBeGreaterThan(0);
  });

  it('lists the way to discover ids when nothing matches', async () => {
    await expect(resolveTemplateRef('no-such-template', dir)).rejects.toThrow(
      'Template not found: no-such-template (not a file, not a packaged template; see leclap samples list)'
    );
  });

  it('reports a file that is not JSON by its name', async () => {
    await fs.writeFile(path.join(dir, 'broken.json'), '{ nope');

    await expect(resolveTemplateRef('broken.json', dir)).rejects.toThrow(/broken\.json/);
  });
});

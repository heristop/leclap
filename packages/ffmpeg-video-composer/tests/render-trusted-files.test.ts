import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import FilesystemNodeAdapter from '@/platform/filesystem/FilesystemNodeAdapter';
import { trustBoundFiles } from '@/services/render-setup-node';

// Each Node render hands the adapter the files its config bound, and only those; the next render starts over.
describe('trustBoundFiles', () => {
  let outside: string;
  let assets: string;

  beforeEach(async () => {
    await fs.mkdir(path.resolve('.vitest'), { recursive: true });
    outside = await fs.mkdtemp(path.resolve('.vitest', 'bound-'));
    assets = await fs.mkdtemp(path.resolve('.vitest', 'assets-'));
    await fs.writeFile(path.join(outside, 'before.mp4'), 'bound capture');
  });

  afterEach(async () => {
    await Promise.all([outside, assets].map((dir) => fs.rm(dir, { recursive: true, force: true })));
  });

  it('makes the bound files of this render readable, then forgets them on the next one', async () => {
    const adapter = new FilesystemNodeAdapter();
    const capture = path.join(outside, 'before.mp4');
    adapter.setAssetsDir(assets);

    trustBoundFiles(adapter, { trustedFiles: [capture] });
    const dest = await adapter.fetch(capture);
    expect(await fs.readFile(dest, 'utf-8')).toBe('bound capture');
    await fs.unlink(dest);

    trustBoundFiles(adapter, {});
    await expect(adapter.fetch(capture)).rejects.toThrow(/outside the staged media/);
  });

  // What AssetManager calls for a section's `pictureUrl`, the picture behind an evidence video included.
  it('refuses a picture that leads out of the assets directory, however it is written', async () => {
    const adapter = new FilesystemNodeAdapter();
    const secret = path.join(outside, 'secret.png');

    await fs.writeFile(secret, 'secret');
    await fs.symlink(secret, path.join(assets, 'link.png'));
    await fs.writeFile(path.join(assets, 'dusk.png'), 'picture');
    adapter.setAssetsDir(assets);
    trustBoundFiles(adapter, {});

    for (const url of [`../${path.basename(outside)}/secret.png`, secret, 'link.png']) {
      await expect(adapter.fetch(url), url).rejects.toThrow(/outside the staged media|not found in the assets dir/);
      expect(await adapter.resolveLocalAsset(url), url).toBeNull();
    }

    const dest = await adapter.fetch('dusk.png');

    expect(await fs.readFile(dest, 'utf-8')).toBe('picture');
    await fs.unlink(dest);
  });
});

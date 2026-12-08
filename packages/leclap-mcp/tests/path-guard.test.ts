import 'reflect-metadata';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { assertWithinMediaDir } from '../src/compose/pathGuard.js';
import { resolveVideoPaths } from '../src/tools/composeVideo.js';

let mediaDir: string;
let outsideDir: string;

beforeEach(async () => {
  // realpath the temp roots up front: macOS resolves /var → /private/var, so the guard's
  // realpath comparison only lines up when the fixtures are themselves canonicalized.
  mediaDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-media-')));
  outsideDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-outside-')));
});

afterEach(async () => {
  await fs.rm(mediaDir, { recursive: true, force: true });
  await fs.rm(outsideDir, { recursive: true, force: true });
});

describe('assertWithinMediaDir', () => {
  it('rejects a relative path', async () => {
    await expect(assertWithinMediaDir('relative/clip.mp4', mediaDir)).rejects.toThrow(/absolute/);
  });

  it('rejects a missing file', async () => {
    const missing = path.join(mediaDir, 'nope.mp4');
    await expect(assertWithinMediaDir(missing, mediaDir)).rejects.toThrow(/does not exist/);
  });

  it('rejects a file outside the media dir', async () => {
    const outside = path.join(outsideDir, 'clip.mp4');
    await fs.writeFile(outside, 'x');

    await expect(assertWithinMediaDir(outside, mediaDir)).rejects.toThrow(/escapes the media/);
  });

  it('rejects a traversal path that climbs out of the media dir', async () => {
    const outside = path.join(outsideDir, 'clip.mp4');
    await fs.writeFile(outside, 'x');
    const traversal = path.join(mediaDir, '..', path.basename(outsideDir), 'clip.mp4');

    await expect(assertWithinMediaDir(traversal, mediaDir)).rejects.toThrow(/escapes the media/);
  });

  it('rejects a symlink inside the media dir that escapes it', async () => {
    const target = path.join(outsideDir, 'secret.mp4');
    await fs.writeFile(target, 'x');
    const link = path.join(mediaDir, 'link.mp4');
    await fs.symlink(target, link);

    await expect(assertWithinMediaDir(link, mediaDir)).rejects.toThrow(/escapes the media/);
  });

  it('returns the realpath for a file inside the media dir', async () => {
    const clip = path.join(mediaDir, 'clip.mp4');
    await fs.writeFile(clip, 'x');

    await expect(assertWithinMediaDir(clip, mediaDir)).resolves.toBe(await fs.realpath(clip));
  });
});

describe('the capture root', () => {
  let captures: string;

  beforeEach(async () => {
    captures = path.join(outsideDir, 'captures');
    await fs.mkdir(path.join(captures, 'c1'), { recursive: true });
  });

  it('accepts a clip under the capture root as well as one under the media dir', async () => {
    const recorded = path.join(captures, 'c1', 'desktop-before.webm');
    const own = path.join(mediaDir, 'clip.mp4');
    await fs.writeFile(recorded, 'x');
    await fs.writeFile(own, 'x');

    const result = await resolveVideoPaths({ a: recorded, b: own }, mediaDir, captures);

    expect(result).toEqual({ ok: true, paths: { a: await fs.realpath(recorded), b: await fs.realpath(own) } });
  });

  it('refuses a symlink from the capture root to a file outside it', async () => {
    const secret = path.join(mediaDir, '..', 'secret-outside.mp4');
    await fs.writeFile(secret, 'x');
    await fs.symlink(secret, path.join(captures, 'c1', 'link.webm'));

    const result = await resolveVideoPaths({ a: path.join(captures, 'c1', 'link.webm') }, mediaDir, captures);

    expect(result).toMatchObject({ isError: true });
    await fs.rm(secret, { force: true });
  });

  it('refuses another folder of the output dir', async () => {
    const render = path.join(outsideDir, 'render-1');
    await fs.mkdir(render);
    await fs.writeFile(path.join(render, 'output.mp4'), 'x');

    const result = await resolveVideoPaths({ a: path.join(render, 'output.mp4') }, mediaDir, captures);

    expect(result).toMatchObject({ isError: true });
  });

  it('keeps the media dir as the only root without a capture root', async () => {
    const recorded = path.join(captures, 'c1', 'desktop-before.webm');
    await fs.writeFile(recorded, 'x');

    expect(await resolveVideoPaths({ a: recorded }, mediaDir)).toMatchObject({ isError: true });
  });
});

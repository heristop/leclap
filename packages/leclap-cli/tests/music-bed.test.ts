import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';
import { MUSIC_BED_BYTES, loadMusicBed, musicBedRefusals } from '../src/music-bed';
import { bindChecked } from '../src/render-args';

// #262: `evidence.music.src` (leclap.config.json) or `music.src` (a content file) names the bed. The CLI reads it like a
// capture: from inside the project only, a regular file, an audio file by its first bytes, bounded in size; the engine
// is handed the real path that passed, trusted by exact path.

const template = { global: { fields: {} }, sections: [] } as unknown as TemplateDescriptor;
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(16)]);
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt ')]);

describe('the music bed file', () => {
  let tmp: string;
  let root: string;
  let content: string;

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'music-bed-')));
    root = path.join(tmp, 'project');
    content = path.join(root, 'pr');
    await fs.mkdir(path.join(content, 'audio'), { recursive: true });
    await fs.mkdir(path.join(root, 'brand'), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const house = (src: string) => ({ evidence: { music: { src } } });

  it('reads the project file bed against the project root, and the content bed against the content folder', async () => {
    await fs.writeFile(path.join(root, 'brand', 'bed.mp3'), MP3);
    await fs.writeFile(path.join(content, 'audio', 'own.wav'), WAV);

    expect(await loadMusicBed({}, root, content, house('brand/bed.mp3'))).toMatchObject({
      refusals: [],
      bed: { at: 'evidence.music.src', real: path.join(root, 'brand', 'bed.mp3') },
    });
    // The content wins over the house, as everywhere else.
    expect(
      await loadMusicBed({ music: { src: 'audio/own.wav' } }, root, content, house('brand/bed.mp3'))
    ).toMatchObject({
      bed: { at: 'music.src', real: path.join(content, 'audio', 'own.wav') },
    });
  });

  it('names no bed, and asks nothing, without a src', async () => {
    expect(await loadMusicBed({}, root, content, undefined)).toEqual({ refusals: [], bed: null });
    expect(await loadMusicBed({ music: { volume: 0.2 } }, root, content, house(''))).toEqual({
      refusals: [],
      bed: null,
    });
  });

  it('refuses a missing file, an outside one and a link out of the project with the same message', async () => {
    const outside = path.join(tmp, 'outside.mp3');

    await fs.writeFile(outside, MP3);
    await fs.symlink(outside, path.join(root, 'brand', 'link.mp3'));

    const refused = async (src: string) => (await musicBedRefusals({}, root, content, house(src)))[0];
    const missing = await refused('brand/none.mp3');
    const out = await refused(outside);
    const linked = await refused('brand/link.mp3');

    expect(missing).toMatchObject({ path: 'evidence.music.src', code: 'music_bed_unreadable' });
    expect(out.message.replace(outside, 'X')).toBe(missing.message.replace(path.join(root, 'brand/none.mp3'), 'X'));
    expect(linked.message).toContain('does not exist inside the project');
  });

  it('refuses a directory, a URL, something that is not audio and a file that is too large', async () => {
    await fs.writeFile(path.join(root, 'brand', 'text.mp3'), 'not audio at all');
    await fs.mkdir(path.join(root, 'brand', 'dir.mp3'));
    await fs.writeFile(path.join(root, 'brand', 'big.mp3'), MP3);
    await fs.truncate(path.join(root, 'brand', 'big.mp3'), MUSIC_BED_BYTES + 1);

    const refused = async (src: string) => (await musicBedRefusals({}, root, content, house(src)))[0]?.message ?? '';

    expect(await refused('brand/dir.mp3')).toContain('not a regular file');
    expect(await refused('brand/text.mp3')).toContain('not an audio file');
    expect(await refused('brand/big.mp3')).toContain('too large');
    expect(await refused('https://example.com/bed.mp3')).toContain('not a URL');
  });

  it('hands the engine the real path, trusted, in place of the string written', async () => {
    await fs.writeFile(path.join(root, 'brand', 'bed.mp3'), MP3);

    const fromProject = await bindChecked(
      { fields: {}, project: house('brand/bed.mp3') } as {
        fields?: unknown;
        project?: unknown;
        trustedFiles?: string[];
      },
      template,
      { root, base: content }
    );
    const fromContent = await bindChecked(
      { fields: { music: { src: '../brand/bed.mp3' } }, project: {} } as {
        fields?: unknown;
        project?: unknown;
        trustedFiles?: string[];
      },
      template,
      { root, base: content }
    );
    const real = path.join(root, 'brand', 'bed.mp3');

    expect((fromProject.project as ReturnType<typeof house>).evidence.music.src).toBe(real);
    expect(fromProject.trustedFiles).toContain(real);
    expect((fromContent.fields as { music: { src: string } }).music.src).toBe(real);
    expect(fromContent.trustedFiles).toContain(real);
  });

  it('stops a render whose bed is refused, listing why', async () => {
    await expect(
      bindChecked(
        { fields: {}, project: house('brand/none.mp3') } as { fields?: unknown; project?: unknown },
        template,
        {
          root,
          base: content,
        }
      )
    ).rejects.toThrow(/evidence\.music\.src: .*does not exist inside the project/);
  });
});

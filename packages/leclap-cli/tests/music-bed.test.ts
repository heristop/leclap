import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EVIDENCE_MUSIC_DEFAULT_TRACK, type TemplateDescriptor } from 'ffmpeg-video-composer';
import { MUSIC_BED_BYTES, loadMusicBed, musicBedAdvisories, musicBedRefusals } from '../src/music-bed';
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

    const fromHouse = await loadMusicBed({}, root, content, house('brand/bed.mp3'));

    expect(fromHouse).toMatchObject({ refusals: [], bed: { at: 'evidence.music.src' } });
    expect(await fs.readFile(fromHouse.bed?.real ?? '')).toEqual(MP3);
    // The content wins over the house, as everywhere else.
    const own = await loadMusicBed({ music: { src: 'audio/own.wav' } }, root, content, house('brand/bed.mp3'));

    expect(own.bed?.at).toBe('music.src');
    expect(path.basename(own.bed?.real ?? '')).toMatch(/^music-[0-9a-f]{8}\.wav$/);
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
    const given = (fromProject.project as ReturnType<typeof house>).evidence.music.src;
    const written = (fromContent.fields as { music: { src: string } }).music.src;

    // The engine is handed a plain-named copy (never the project file), and trusts that copy only.
    expect(path.basename(given)).toMatch(/^music-[0-9a-f]{8}\.mp3$/);
    expect(given).not.toContain(root);
    expect(fromProject.trustedFiles).toEqual([given]);
    expect(written).toBe(given);
    expect(fromContent.trustedFiles).toEqual([given]);
  });

  it('copies a bed under a name FFmpeg and the arg guard accept, whatever the file is called', async () => {
    await fs.writeFile(path.join(root, 'brand', 'my track %d.mp3'), MP3);

    const { bed, refusals } = await loadMusicBed({}, root, content, house('brand/my track %d.mp3'));

    expect(refusals).toEqual([]);
    expect(path.basename(bed?.real ?? '')).toMatch(/^music-[0-9a-f]{8}\.mp3$/);
    expect(bed?.real).not.toMatch(/[\s%]/);
    // The same file under the same name: one copy.
    expect((await loadMusicBed({}, root, content, house('brand/my track %d.mp3'))).bed?.real).toBe(bed?.real);
  });

  it('reads the file once: what changes afterwards does not reach the render', async () => {
    const file = path.join(root, 'brand', 'bed.mp3');

    await fs.writeFile(file, MP3);

    const { bed } = await loadMusicBed({}, root, content, house('brand/bed.mp3'));

    await fs.writeFile(file, 'swapped for something else');
    await fs.rm(file);
    await fs.symlink('/etc/hosts', file);

    expect(await fs.readFile(bed?.real ?? '')).toEqual(MP3);
  });

  it('never blocks on a FIFO, and refuses it as not a regular file', async () => {
    const fifo = path.join(root, 'brand', 'pipe.mp3');

    execFileSync('mkfifo', [fifo]);

    const refused = await musicBedRefusals({}, root, content, house('brand/pipe.mp3'));

    expect(refused[0]?.message).toContain('not a regular file');
    expect((await loadMusicBed({}, root, content, house('brand/pipe.mp3'))).bed).toBeNull();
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

describe('the advisory of a bed a logo beat takes the slot of', () => {
  const beat = { cards: { logoBeat: { media: 'brand/logo.gif' } } };

  it('warns when a logo beat with media, sound or not, leaves the bed out', () => {
    expect(musicBedAdvisories({}, { evidence: { music: { src: 'bed.mp3' }, ...beat } })).toMatchObject([
      { code: 'music_bed_ignored', path: 'evidence.music.src' },
    ]);
    expect(musicBedAdvisories({ music: { src: 'bed.mp3' }, ...beat }, {})).toMatchObject([{ path: 'music.src' }]);
  });

  it('says nothing without a bed or without a beat', () => {
    expect(musicBedAdvisories({}, { evidence: beat })).toEqual([]);
    expect(musicBedAdvisories({}, { evidence: { music: { src: 'bed.mp3' } } })).toEqual([]);
  });
});

describe('the music bed from the library', () => {
  let tmp: string;
  let root: string;
  let content: string;

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'music-track-')));
    root = path.join(tmp, 'project');
    content = path.join(root, 'pr');
    await fs.mkdir(content, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  type Bound = { fields?: unknown; project?: unknown; trustedFiles?: string[] };
  const bind = (config: Bound) => bindChecked(config, template, { root, base: content });
  const houseOf = (bound: Bound) => (bound.project as { evidence: { music: unknown } }).evidence.music;

  it('reads no file for a track: nothing is opened, copied or trusted, so no user-file check can refuse it', async () => {
    expect(await loadMusicBed({}, root, content, { evidence: { music: { track: 'lofi-chill' } } })).toEqual({
      refusals: [],
      bed: null,
    });
    expect(await loadMusicBed({ music: { track: 'lofi-chill' } }, root, content, {})).toEqual({
      refusals: [],
      bed: null,
    });

    const bound = await bind({ fields: {}, project: { evidence: { music: { track: 'lofi-chill', volume: 0.2 } } } });

    expect(houseOf(bound)).toEqual({ track: 'lofi-chill', volume: 0.2 });
    expect(bound.trustedFiles).toBeUndefined();
  });

  it('turns true into the default track, in the project file or in the content', async () => {
    const fromHouse = await bind({ fields: {}, project: { evidence: { music: true } } });
    const fromContent = await bind({ fields: { music: true }, project: {} });

    expect(EVIDENCE_MUSIC_DEFAULT_TRACK).toBe('afterword-zen-lofi');
    expect(houseOf(fromHouse)).toEqual({ track: EVIDENCE_MUSIC_DEFAULT_TRACK });
    expect((fromContent.fields as { music: unknown }).music).toEqual({ track: EVIDENCE_MUSIC_DEFAULT_TRACK });
  });

  it('leaves false and an absent music as they are', async () => {
    const off = await bind({ fields: { music: false }, project: { evidence: { music: false } } });

    expect(houseOf(off)).toBe(false);
    expect((off.fields as { music: unknown }).music).toBe(false);
    expect(await loadMusicBed({}, root, content, {})).toEqual({ refusals: [], bed: null });
  });

  it('refuses an unknown id, listing a few valid ones, and an id that is a path', async () => {
    const refused = await musicBedRefusals({ music: { track: 'no-such-track' } }, root, content, {});

    expect(refused).toMatchObject([{ path: 'music.track', code: 'music_bed_unreadable' }]);
    expect(refused[0]?.message).toContain('no-such-track');
    expect(refused[0]?.message).toContain('afterword-zen-lofi');
    expect(
      await musicBedRefusals({}, root, content, { evidence: { music: { track: '../../etc/passwd' } } })
    ).toMatchObject([{ path: 'evidence.music.track' }]);
    await expect(bind({ fields: { music: { track: 'nope' } }, project: {} })).rejects.toThrow(/music\.track: .*nope/);
  });

  it('refuses a track that is not a string, or is empty', async () => {
    for (const track of [5, true, ['lofi-chill'], {}, '']) {
      const refused = await musicBedRefusals({ music: { track } }, root, content, {});

      expect(refused).toMatchObject([{ path: 'music.track', code: 'music_bed_unreadable' }]);
    }
    expect(await musicBedRefusals({}, root, content, { evidence: { music: { track: 5 } } })).toMatchObject([
      { path: 'evidence.music.track' },
    ]);
    await expect(bind({ fields: { music: { track: 5 } }, project: {} })).rejects.toThrow(/music\.track/);
  });

  it('turns the bed off for a content music of null (or false), whatever the project file names', async () => {
    await fs.writeFile(path.join(root, 'bed.mp3'), MP3);

    for (const off of [null, false]) {
      const fromTrack = await bind({
        fields: { music: off },
        project: { evidence: { music: { track: 'lofi-chill' } } },
      });
      const fromSrc = await bind({ fields: { music: off }, project: { evidence: { music: { src: 'bed.mp3' } } } });

      expect((fromTrack.fields as { music: unknown }).music).toBe(off);
      expect((fromSrc.fields as { music: unknown }).music).toBe(off);
      expect(fromSrc.trustedFiles).toBeUndefined();
    }
    expect(await loadMusicBed({ music: null }, root, content, { evidence: { music: { src: 'bed.mp3' } } })).toEqual({
      refusals: [],
      bed: null,
    });
  });

  it('refuses a src and a track named together', async () => {
    const refused = await musicBedRefusals({ music: { src: 'a.mp3', track: 'lofi-chill' } }, root, content, {});

    expect(refused).toMatchObject([{ path: 'music', code: 'music_bed_unreadable' }]);
  });

  it('lets the content win over the project file, whichever of src or track each names', async () => {
    await fs.writeFile(path.join(root, 'bed.mp3'), MP3);

    const trackOverSrc = await bind({
      fields: { music: { track: 'lofi-chill' } },
      project: { evidence: { music: { src: 'bed.mp3', volume: 0.3 } } },
    });
    const srcOverTrack = await bind({
      fields: { music: { src: '../bed.mp3' } },
      project: { evidence: { music: { track: 'lofi-chill', volume: 0.3 } } },
    });
    const trueOverSrc = await bind({ fields: { music: true }, project: { evidence: { music: { src: 'bed.mp3' } } } });

    expect(houseOf(trackOverSrc)).toEqual({ volume: 0.3 });
    expect((trackOverSrc.fields as { music: unknown }).music).toEqual({ track: 'lofi-chill' });
    expect(houseOf(srcOverTrack)).toEqual({ volume: 0.3 });
    expect(trackOverSrc.trustedFiles).toBeUndefined();
    expect(srcOverTrack.trustedFiles).toHaveLength(1);
    expect(houseOf(trueOverSrc)).toEqual({});
  });

  it('warns that a logo beat with media leaves a track out, like a file bed', () => {
    const beat = { cards: { logoBeat: { media: 'beat.mp4' } } };

    expect(musicBedAdvisories({}, { evidence: { music: { track: 'lofi-chill' }, ...beat } })).toMatchObject([
      { code: 'music_bed_ignored', path: 'evidence.music.track' },
    ]);
    expect(musicBedAdvisories({ music: true, ...beat }, {})).toMatchObject([{ path: 'music' }]);
  });
});

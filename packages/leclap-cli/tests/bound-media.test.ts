import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';
import { mediaRefusals } from '../src/bound-media';
import { projectRoot } from '../src/project-file';
import { bindChecked } from '../src/render-args';

// The CLI hands the engine the files a content file names; it first checks each one (R19).
const template = {
  global: {
    fields: {
      viewports: {
        type: 'list',
        items: {
          type: 'object',
          properties: {
            sides: { type: 'list', items: { type: 'object', properties: { capture: { type: 'media' } } } },
          },
        },
      },
    },
  },
  sections: [],
} as unknown as TemplateDescriptor;

// The first bytes of each media kind the evidence template takes.
const MAGIC: Record<string, Buffer> = {
  png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  jpg: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]),
  gif: Buffer.from('GIF89a\0\0'),
  webp: Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 ')]),
  mp4: Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom')]),
  webm: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]),
};

const fieldsWith = (captures: string[]) => ({ viewports: [{ sides: captures.map((capture) => ({ capture })) }] });

describe('mediaRefusals', () => {
  let tmp: string;
  let root: string;

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'bound-media-')));
    root = path.join(tmp, 'project');
    await fs.mkdir(path.join(root, 'raw', 'deep'), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const write = async (file: string, bytes: Buffer | string) => {
    await fs.writeFile(file, bytes);

    return file;
  };

  it('accepts an image or a video inside the project, in any subfolder', async () => {
    const files = await Promise.all(
      Object.entries(MAGIC).map(([kind, bytes]) => write(path.join(root, 'raw', 'deep', `shot.${kind}`), bytes))
    );

    expect(await mediaRefusals(template, fieldsWith(files), root)).toEqual([]);
  });

  it('refuses a file outside the project, reached through .. or by an absolute path, naming the field and the root', async () => {
    const outside = await write(path.join(tmp, 'outside.mp4'), MAGIC.mp4);
    const dotted = path.join(root, 'raw', '..', '..', 'outside.mp4');
    const refusals = await mediaRefusals(template, fieldsWith([outside, dotted]), root);

    expect(refusals.map((r) => r.code)).toEqual(['media_outside_project', 'media_outside_project']);
    expect(refusals[0].path).toBe('viewports[0].sides[0].capture');
    expect(refusals[1].path).toBe('viewports[0].sides[1].capture');
    expect(refusals[0].message).toContain(root);
    expect(refusals[0].message).toContain('move');
  });

  it('refuses a sibling folder whose name only starts like the project', async () => {
    await fs.mkdir(`${root}-other`);
    const lookalike = await write(path.join(`${root}-other`, 'shot.png'), MAGIC.png);

    expect((await mediaRefusals(template, fieldsWith([lookalike]), root)).map((r) => r.code)).toEqual([
      'media_outside_project',
    ]);
  });

  it('refuses a symlink inside the project that points outside it', async () => {
    const outside = await write(path.join(tmp, 'outside.png'), MAGIC.png);
    const link = path.join(root, 'raw', 'link.png');
    await fs.symlink(outside, link);

    expect((await mediaRefusals(template, fieldsWith([link]), root)).map((r) => r.code)).toEqual([
      'media_outside_project',
    ]);
  });

  it('refuses a directory and a device', async () => {
    const refusals = await mediaRefusals(template, fieldsWith([path.join(root, 'raw'), '/dev/null']), root);

    expect(refusals.map((r) => r.code)).toEqual(['media_not_a_file', 'media_not_a_file']);
  });

  it.runIf(process.platform !== 'win32')('refuses a fifo inside the project', async () => {
    const fifo = path.join(root, 'raw', 'pipe.mp4');
    execFileSync('mkfifo', [fifo]);

    expect((await mediaRefusals(template, fieldsWith([fifo]), root)).map((r) => r.code)).toEqual(['media_not_a_file']);
  });

  it('refuses a text file renamed .png: the content decides, not the extension', async () => {
    const text = await write(path.join(root, 'raw', 'notes.png'), 'just some text, not a picture\n');
    const empty = await write(path.join(root, 'raw', 'empty.webm'), '');

    expect((await mediaRefusals(template, fieldsWith([text, empty]), root)).map((r) => r.code)).toEqual([
      'media_not_media',
      'media_not_media',
    ]);
  });

  // A QuickTime atom: its 4-byte big-endian size, its type, then padding up to `length` bytes.
  const atom = (type: string, size: number, length = 16) => {
    const bytes = Buffer.alloc(length);
    bytes.writeUInt32BE(size, 0);
    bytes.write(type, 4, 'latin1');

    return bytes;
  };

  it('accepts a legacy QuickTime file whose first atom has a plausible size', async () => {
    const files = await Promise.all(
      ['moov', 'mdat', 'free', 'skip', 'wide', 'pnot', 'uuid'].map((type) =>
        write(path.join(root, 'raw', `${type}.mov`), atom(type, 8))
      )
    );

    expect(await mediaRefusals(template, fieldsWith(files), root)).toEqual([]);
  });

  it('refuses a text that only spells an atom type, an atom of implausible size and an ftyp with no brand', async () => {
    const files = await Promise.all([
      write(path.join(root, 'raw', 'free.txt'), 'The free software license, version 3\n'),
      write(path.join(root, 'raw', 'small.mov'), atom('mdat', 4)),
      write(path.join(root, 'raw', 'large.mov'), atom('moov', 4096)),
      write(
        path.join(root, 'raw', 'nobrand.mp4'),
        Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftyp'), Buffer.alloc(4)])
      ),
    ]);

    expect((await mediaRefusals(template, fieldsWith(files), root)).map((r) => r.code)).toEqual([
      'media_not_media',
      'media_not_media',
      'media_not_media',
      'media_not_media',
    ]);
  });

  it('binds the checked real path, not the path the content gave', async () => {
    const real = await write(path.join(root, 'raw', 'deep', 'shot.png'), MAGIC.png);
    const link = path.join(root, 'raw', 'alias.png');
    await fs.symlink(real, link);

    const bound = await bindChecked(
      { fields: fieldsWith([link]) } as {
        fields: unknown;
        trustedFiles?: string[];
        userVideoPaths?: Record<string, string>;
      },
      template,
      { root }
    );

    expect(bound.fields).toEqual(fieldsWith([real]));
    expect(bound.trustedFiles).toEqual([real]);
    expect(bound.userVideoPaths).toEqual({ [real]: real });
  });

  it('refuses an output that is a capture the content binds, compared by real path', async () => {
    const real = await write(path.join(root, 'raw', 'deep', 'shot.png'), MAGIC.png);
    const link = path.join(root, 'raw', 'alias.png');
    await fs.symlink(real, link);
    const config = { fields: fieldsWith([real]) } as { fields: unknown; trustedFiles?: string[] };

    await expect(bindChecked(config, template, { root, outputAbs: link })).rejects.toThrow(
      /--output .*alias\.png is also an input/
    );
    await expect(bindChecked(config, template, { root, outputAbs: path.join(root, 'out.mp4') })).resolves.toBeDefined();
  });

  it('refuses an output that is a capture under another letter case, on a case-insensitive volume', async (ctx) => {
    const real = await write(path.join(root, 'raw', 'deep', 'shot.png'), MAGIC.png);
    const upper = path.join(root, 'RAW', 'Deep', 'SHOT.png');
    const caseInsensitive = await fs.access(upper).then(
      () => true,
      () => false
    );

    if (!caseInsensitive) ctx.skip();

    const config = { fields: fieldsWith([real]) } as { fields: unknown; trustedFiles?: string[] };

    await expect(bindChecked(config, template, { root, outputAbs: upper })).rejects.toThrow(
      /--output .*SHOT\.png is also an input/
    );
  });

  it('reads a relative capture against the content folder: a miss is refused by key, a hit is bound by real path', async () => {
    const real = await write(path.join(root, 'raw', 'deep', 'shot.png'), MAGIC.png);
    const base = path.join(root, 'raw');
    const refusals = await mediaRefusals(template, fieldsWith(['deep/typo.png']), root, base);

    expect(refusals.map((r) => [r.path, r.code])).toEqual([['viewports[0].sides[0].capture', 'media_missing']]);
    expect(refusals[0].message).toContain(path.join(base, 'deep', 'typo.png'));

    const bound = await bindChecked(
      { fields: fieldsWith(['deep/shot.png']) } as { fields: unknown; trustedFiles?: string[] },
      template,
      { root, base }
    );

    expect(bound.fields).toEqual(fieldsWith([real]));
    expect(bound.trustedFiles).toEqual([real]);
  });

  it('refuses a missing file', async () => {
    expect(
      (await mediaRefusals(template, fieldsWith([path.join(root, 'raw', 'gone.mp4')]), root)).map((r) => r.code)
    ).toEqual(['media_missing']);
  });

  describe('the files a section of the content names', () => {
    const sectioned = {
      global: {
        fields: {
          sections: { type: 'list', items: { type: 'object', properties: { section: { type: 'section' } } } },
        },
      },
      sections: [],
    } as unknown as TemplateDescriptor;
    const still = (url: string) => ({
      sections: [{ section: { name: 'still', type: 'image_background', options: { duration: 2 }, inputs: [{ url }] } }],
    });

    it('checks every absolute path inside the section, by its place in the content', async () => {
      const inside = await write(path.join(root, 'raw', 'still.png'), MAGIC.png);
      const outside = await write(path.join(tmp, 'outside.png'), MAGIC.png);

      expect(await mediaRefusals(sectioned, still(inside), root)).toEqual([]);
      expect((await mediaRefusals(sectioned, still(outside), root)).map((r) => [r.path, r.code])).toEqual([
        ['sections[0].section.inputs[0].url', 'media_outside_project'],
      ]);
    });

    it('takes a sound as well as an image or a video, and binds the real path', async () => {
      const real = await write(
        path.join(root, 'raw', 'deep', 'tick.wav'),
        Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVE')])
      );
      const link = path.join(root, 'raw', 'tick.wav');
      await fs.symlink(real, link);
      const text = await write(path.join(root, 'raw', 'notes.png'), 'not media\n');

      expect((await mediaRefusals(sectioned, still(text), root)).map((r) => r.code)).toEqual(['media_not_media']);

      const bound = await bindChecked(
        { fields: still(link) } as { fields: unknown; trustedFiles?: string[] },
        sectioned,
        {
          root,
        }
      );

      expect(bound.fields).toEqual(still(real));
      expect(bound.trustedFiles).toEqual([real]);
    });
  });

  describe('the house-style files a content file names (logo beat, corner mark)', () => {
    const AUDIO: Record<string, Buffer> = {
      mp3: Buffer.from('ID3\x04\0\0\0\0\0\0\0\0'),
      aac: Buffer.from([0xff, 0xf1, 0x50, 0x80, 0, 0, 0, 0, 0, 0, 0, 0]),
      m4a: Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypM4A ')]),
      wav: Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVE')]),
      ogg: Buffer.from('OggS\0\x02\0\0\0\0\0\0'),
      flac: Buffer.from('fLaC\0\0\0\x22\0\0\0\0'),
    };

    const content = (files: { media?: string; audio?: string; text?: string; mark?: string; corner?: string }) => ({
      cards: {
        logoBeat: {
          media: files.media,
          audio: files.audio,
          text: { image: files.text, fade: 0.3 },
          mark: { image: files.mark, size: 119 },
        },
      },
      cornerMark: { url: files.corner, width: 56 },
    });

    it('accepts images and sounds inside the project', async () => {
      const image = await write(path.join(root, 'raw', 'logo.png'), MAGIC.png);
      const gif = await write(path.join(root, 'raw', 'logo.gif'), MAGIC.gif);
      const sounds = await Promise.all(
        Object.entries(AUDIO).map(([kind, bytes]) => write(path.join(root, 'raw', `jingle.${kind}`), bytes))
      );

      for (const audio of sounds) {
        expect(
          await mediaRefusals(template, content({ media: gif, audio, text: image, mark: image, corner: image }), root)
        ).toEqual([]);
      }
    });

    it('refuses each one outside the project or not of its kind, naming its key in the content', async () => {
      const outside = await write(path.join(tmp, 'secret.png'), MAGIC.png);
      const text = await write(path.join(root, 'raw', 'notes.png'), 'just some text');
      const sound = await write(path.join(root, 'raw', 'jingle.mp3'), AUDIO.mp3);
      const refusals = await mediaRefusals(
        template,
        content({ media: outside, audio: text, text, mark: path.join(root, 'gone.png'), corner: sound }),
        root
      );

      expect(refusals.map((r) => [r.path, r.code])).toEqual([
        ['cards.logoBeat.media', 'media_outside_project'],
        ['cards.logoBeat.audio', 'media_not_media'],
        ['cards.logoBeat.text.image', 'media_not_media'],
        ['cards.logoBeat.mark.image', 'media_missing'],
        ['cornerMark.url', 'media_not_media'],
      ]);
      expect(refusals[1].message).toContain('not an audio file');
      expect(refusals[2].message).toContain('not an image or a video');
    });

    it('refuses them at render too, before binding', async () => {
      const outside = await write(path.join(tmp, 'jingle.mp3'), AUDIO.mp3);

      await expect(bindChecked({ fields: content({ audio: outside }) }, template, { root })).rejects.toThrow(
        /cards\.logoBeat\.audio: .*outside the project/
      );
    });

    it('binds the checked ones inside the project, outside the assets directory, as trusted files by real path', async () => {
      const gif = await write(path.join(root, 'raw', 'logo.gif'), MAGIC.gif);
      const jingle = await write(path.join(root, 'raw', 'jingle.mp3'), AUDIO.mp3);
      await fs.symlink(gif, path.join(root, 'raw', 'deep', 'mark.gif'));
      const mark = path.join(root, 'raw', 'deep', 'mark.gif');

      const config: { fields: unknown; trustedFiles?: string[]; userVideoPaths?: Record<string, string> } = {
        fields: content({ media: gif, audio: jingle, mark, corner: 'assets/brand/corner.png' }),
      };
      const bound = await bindChecked(config, template, { root });
      const beat = (bound.fields as ReturnType<typeof content>).cards.logoBeat;

      expect(bound.trustedFiles?.sort()).toEqual([gif, jingle].sort());
      expect(beat.media).toBe(gif);
      expect(beat.mark.image).toBe(gif);
      expect((bound.fields as ReturnType<typeof content>).cornerMark.url).toBe('assets/brand/corner.png');
      expect(bound.userVideoPaths).toBeUndefined();
    });

    it('leaves relative paths and urls to the engine, which reads them under the assets directory', async () => {
      expect(
        await mediaRefusals(
          template,
          content({ media: 'assets/brand/logo.gif', corner: 'https://cdn.example/mark.png' }),
          root
        )
      ).toEqual([]);
    });
  });
});

describe('projectRoot', () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'project-root-')));
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('is the folder of the leclap.config.json found from cwd up, else cwd', async () => {
    const nested = path.join(tmp, 'a', 'b');
    await fs.mkdir(nested, { recursive: true });

    expect(projectRoot(nested)).not.toBe(tmp);
    await fs.writeFile(path.join(tmp, 'leclap.config.json'), '{}');
    expect(projectRoot(nested)).toBe(tmp);
  });

  it('is the folder of an explicit --config', async () => {
    await fs.mkdir(path.join(tmp, 'conf'));
    await fs.writeFile(path.join(tmp, 'conf', 'house.json'), '{}');

    expect(projectRoot(tmp, 'conf/house.json')).toBe(path.join(tmp, 'conf'));
  });
});

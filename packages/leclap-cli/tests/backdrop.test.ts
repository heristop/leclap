import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';
import { backdropChecks } from '../src/backdrop';
import { acceptedBackdrop, mediaRefusals } from '../src/bound-media';
import { bindChecked } from '../src/render-args';
import { attachBackdropFindings, type RenderInputs } from '../src/validate-checks';

const template = {
  global: {
    theme: { colors: { bg: '#121212', fg: '#ffffff', muted: '#bbbbbb' } },
    fields: { theme: { type: 'object' } },
    scopes: { evidence: { project: 'evidence', defaults: {} } },
  },
  sections: [],
} as unknown as TemplateDescriptor;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom')]);

type Source = 'the content' | 'the project file';

function named(source: Source, backdrop: string | null): RenderInputs {
  return source === 'the content'
    ? { fields: { theme: { backdrop } } as RenderInputs['fields'] }
    : { project: { evidence: { theme: { backdrop } } } };
}

// What the engine would read: the backdrop of the bound config, in the file that names it.
function bound(config: { fields?: unknown; project?: unknown }, source: Source): unknown {
  const holder = source === 'the content' ? config.fields : (config.project as { evidence: unknown }).evidence;

  return (holder as { theme: { backdrop: unknown } }).theme.backdrop;
}

describe('the backdrop of an evidence video, before the render', () => {
  let root = '';
  let assets = '';
  let outside = '';
  const read = vi.fn(async (_file: string) => ({ data: new Uint8Array(300).fill(16) }));

  beforeAll(async () => {
    const tmp = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'backdrop-')));

    root = path.join(tmp, 'project');
    assets = path.join(root, 'assets');
    outside = path.join(tmp, 'secret.png');
    await fs.mkdir(path.join(assets, 'brand'), { recursive: true });
    await fs.writeFile(outside, PNG);
    await fs.writeFile(path.join(assets, 'brand', 'dusk.png'), PNG);
    await fs.writeFile(path.join(assets, 'notes.png'), 'just some text');
    await fs.writeFile(path.join(assets, 'clip.png'), MP4);
    await fs.writeFile(path.join(root, 'beside.png'), PNG);
    await fs.symlink(outside, path.join(assets, 'link.png'));
  });
  beforeEach(() => read.mockClear());
  afterAll(() => fs.rm(path.dirname(root), { recursive: true, force: true }));

  const check = (inputs: RenderInputs, accepted: string[] = []) =>
    backdropChecks(template, inputs, { assetsDir: assets, accepted }, read);

  describe.each<Source>(['the content', 'the project file'])('named by %s', (source) => {
    it('reads nothing when it is null', async () => {
      expect(await check(named(source, null))).toEqual({ errors: [], warnings: [] });
      expect(read).not.toHaveBeenCalled();
    });

    it('takes a relative path under the assets directory, and binds the real path that was checked', async () => {
      const real = path.join(assets, 'brand', 'dusk.png');
      const config = await bindChecked(
        { ...named(source, 'brand/dusk.png'), assetsDir: assets, trustedFiles: undefined },
        template,
        { root }
      );

      expect(await check(named(source, 'brand/dusk.png'))).toEqual({ errors: [], warnings: [] });
      expect(read).toHaveBeenCalledWith(real);
      expect(bound(config, source)).toBe(real);
      expect(config.trustedFiles).toEqual([real]);
    });

    it.each([
      ['a path that climbs out', () => '../../secret.png', 'media_outside_project'],
      ['an absolute path outside', () => outside, 'media_outside_project'],
      ['a symlink that leads outside', () => 'link.png', 'media_outside_project'],
      ['a text file named .png', () => 'notes.png', 'media_not_media'],
      ['a video named .png', () => 'clip.png', 'media_not_media'],
      ['a missing file', () => 'gone.png', 'media_missing'],
      ['a directory', () => 'brand', 'media_not_a_file'],
      ['another protocol', () => 'file:///etc/passwd', 'media_missing'],
    ])('refuses %s without decoding it', async (_what, value, code) => {
      const { errors, warnings } = await check(named(source, value()));

      expect(errors.map((error) => [error.path, error.code])).toEqual([['evidence.theme.backdrop', code]]);
      expect(warnings).toEqual([]);
      expect(read).not.toHaveBeenCalled();
      await expect(bindChecked({ ...named(source, value()), assetsDir: assets }, template, { root })).rejects.toThrow(
        /theme\.backdrop: /
      );
    });
  });

  it('says a video is not a picture', async () => {
    const { errors } = await check(named('the project file', 'clip.png'));

    expect(errors[0].message).toContain('is not a still picture (PNG, JPEG or WebP)');
  });

  it('takes a file of the project the media checks accepted from the content, and only that one', async () => {
    const beside = path.join(root, 'beside.png');
    const { fields } = named('the content', beside);

    expect(await mediaRefusals(template, fields, root)).toEqual([]);
    expect((await check({ fields }, acceptedBackdrop(fields))).errors).toEqual([]);
    expect(bound(await bindChecked({ fields, assetsDir: assets }, template, { root }), 'the content')).toBe(beside);
    expect((await check(named('the project file', beside))).errors.map(({ code }) => code)).toEqual([
      'media_outside_project',
    ]);
  });

  it('reads no more of a file the media checks refused', async () => {
    const refused = { success: false, errors: [{ path: 'theme.backdrop', code: 'media_not_media', message: 'no' }] };
    const dirs = { assetsDir: assets, fontDirs: [] };

    expect(await attachBackdropFindings(refused, template, named('the project file', outside), dirs)).toBe(refused);
  });

  it('advises on a picture the text does not read on', async () => {
    read.mockResolvedValueOnce({ data: new Uint8Array(300).fill(200) });

    expect((await check(named('the project file', 'brand/dusk.png'))).warnings.map(({ path: at }) => at)).toEqual([
      'evidence.theme.ink',
      'evidence.theme.inkSubtle',
    ]);
  });
});

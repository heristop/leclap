import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';
import { cursorSizeFindings, cursorTrackRefusals, loadCursorTracks } from '../src/cursor-tracks';
import { bindChecked } from '../src/render-args';

// A walkthrough or compare side names its recorded pointer track by path; the CLI reads it, as it reads the captures, from
// inside the project only, and hands the engine the parsed track under the very string the content wrote.

const TRACK = {
  version: 1,
  size: [1024, 768],
  events: [
    { t: 0.2, x: 10, y: 10, type: 'move' },
    { t: 1, x: 500, y: 300, type: 'down' },
    { t: 1.1, x: 500, y: 300, type: 'up' },
  ],
};

const template = { global: { fields: {} }, sections: [] } as unknown as TemplateDescriptor;
const fieldsWith = (cursor: unknown) => ({ viewports: [{ name: 'desktop', sides: [{ capture: 'x.webm', cursor }] }] });

describe('cursor tracks', () => {
  let tmp: string;
  let root: string;

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'cursor-tracks-')));
    root = path.join(tmp, 'project');
    await fs.mkdir(path.join(root, 'raw'), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const write = async (file: string, text: string) => {
    await fs.writeFile(file, text);

    return file;
  };

  it('reads no track file for a walkthrough that synthesizes its cursor from the steps', async () => {
    const fields = {
      cursor: { synthesize: true },
      viewports: [{ name: 'desktop', mode: 'walkthrough', sides: [{ capture: 'x.webm' }] }],
    };

    expect(await loadCursorTracks(fields, root, root)).toEqual({ tracks: {}, refusals: [] });
    expect(await cursorTrackRefusals(fields, root, root)).toEqual([]);
  });

  it('loads a track under the string the content wrote, relative or absolute', async () => {
    const file = await write(path.join(root, 'raw', 'a.cursor.json'), JSON.stringify(TRACK));

    expect(await loadCursorTracks(fieldsWith(file), root, root)).toEqual({ tracks: { [file]: TRACK }, refusals: [] });
    expect((await loadCursorTracks(fieldsWith('raw/a.cursor.json'), root, root)).tracks).toEqual({
      'raw/a.cursor.json': TRACK,
    });
  });

  it("loads both sides' tracks of a compare viewport and checks each against its own capture (#259)", async () => {
    await write(path.join(root, 'raw', 'before.cursor.json'), JSON.stringify(TRACK));
    await write(path.join(root, 'raw', 'after.cursor.json'), JSON.stringify({ ...TRACK, size: [800, 600] }));
    const fields = {
      viewports: [
        {
          name: 'desktop',
          sides: [
            { capture: 'raw/before.webm', cursor: 'raw/before.cursor.json' },
            { capture: 'raw/after.webm', cursor: 'raw/after.cursor.json' },
          ],
        },
      ],
    };
    const probe = vi.fn(async () => ({ width: 1024, height: 768 }));
    const findings = await cursorSizeFindings(fields, root, root, probe);

    expect(Object.keys((await loadCursorTracks(fields, root, root)).tracks)).toEqual([
      'raw/before.cursor.json',
      'raw/after.cursor.json',
    ]);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(findings.map((finding) => finding.path)).toEqual(['viewports[0].sides[1].cursor']);
  });

  it('has nothing to load without a cursor', async () => {
    expect(await loadCursorTracks({ viewports: [{ sides: [{ capture: 'x' }] }] }, root, root)).toEqual({
      tracks: {},
      refusals: [],
    });
    expect(await loadCursorTracks(undefined, root, root)).toEqual({ tracks: {}, refusals: [] });
  });

  it('refuses a missing, outside, unparsable or malformed track, by its path in the content', async () => {
    const outside = await write(path.join(tmp, 'b.cursor.json'), JSON.stringify(TRACK));
    const broken = await write(path.join(root, 'raw', 'c.cursor.json'), '{ nope');
    const wrong = await write(path.join(root, 'raw', 'd.cursor.json'), JSON.stringify({ ...TRACK, version: 2 }));
    const at = 'viewports[0].sides[0].cursor';

    for (const [file, message] of [
      [path.join(root, 'raw', 'none.json'), /does not exist inside the project/],
      [outside, /does not exist inside the project/],
      [broken, /not JSON/],
      [wrong, /version/],
      [path.join(root, 'raw'), /not a regular file/],
    ] as const) {
      const refusals = await cursorTrackRefusals(fieldsWith(file), root, root);

      expect(refusals).toEqual([
        { path: at, code: 'cursor_track_unreadable', message: expect.stringMatching(message) },
      ]);
    }
  });

  it('refuses a track file too large to be a recording', async () => {
    const big = await write(path.join(root, 'raw', 'big.cursor.json'), ' '.repeat(3 * 1024 * 1024));

    expect(await cursorTrackRefusals(fieldsWith(big), root, root)).toEqual([
      expect.objectContaining({ code: 'cursor_track_unreadable', message: expect.stringMatching(/too large/) }),
    ]);
  });

  it('binds the loaded tracks into the render config, and fails the render on a refusal', async () => {
    const file = await write(path.join(root, 'raw', 'a.cursor.json'), JSON.stringify(TRACK));
    const bound = await bindChecked({ fields: fieldsWith(file) }, template, { root, base: root });

    expect((bound as { cursorTracks?: unknown }).cursorTracks).toEqual({ [file]: TRACK });
    expect(await bindChecked({ fields: { viewports: [] } }, template, { root, base: root })).not.toHaveProperty(
      'cursorTracks'
    );
    await expect(
      bindChecked({ fields: fieldsWith(path.join(root, 'none.json')) }, template, { root, base: root })
    ).rejects.toThrow(/viewports\[0\]\.sides\[0\]\.cursor: .*does not exist inside the project/);
  });

  it('says a path outside the project is not in it before anything else, never whether it exists or what it is', async () => {
    for (const file of [path.join(tmp, 'missing.json'), tmp]) {
      const refusals = await cursorTrackRefusals(fieldsWith(file), root, root);

      expect(refusals).toEqual([
        expect.objectContaining({ message: `${file} does not exist inside the project (${root})` }),
      ]);
    }
  });

  it('says the same of a missing file and an outside one reached through a link inside the project', async () => {
    await fs.mkdir(path.join(tmp, 'elsewhere'));
    await write(path.join(tmp, 'elsewhere', 'there.json'), JSON.stringify(TRACK));
    await fs.symlink(path.join(tmp, 'elsewhere'), path.join(root, 'linked'));

    for (const file of [path.join(root, 'linked', 'there.json'), path.join(root, 'linked', 'missing.json')]) {
      expect(await cursorTrackRefusals(fieldsWith(file), root, root)).toEqual([
        expect.objectContaining({ message: `${file} does not exist inside the project (${root})` }),
      ]);
    }
  });

  it('accepts a file named like a parent folder, inside the project', async () => {
    const file = await write(path.join(root, '..dots.json'), JSON.stringify(TRACK));

    expect(await cursorTrackRefusals(fieldsWith(file), root, root)).toEqual([]);
  });

  describe('a hidden cursor', () => {
    const missing = () => path.join(root, 'raw', 'none.cursor.json');
    const withViewport = (view: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
      ...extra,
      viewports: [{ name: 'desktop', ...view, sides: [{ capture: 'x.webm', cursor: missing() }] }],
    });

    it('is not read, refused or size-checked when the viewport skin is none', async () => {
      const fields = withViewport({ cursor: { skin: 'none' } });
      const probe = vi.fn(async () => ({ width: 1, height: 1 }));

      expect(await loadCursorTracks(fields, root, root)).toEqual({ tracks: {}, refusals: [] });
      expect(await cursorTrackRefusals(fields, root, root)).toEqual([]);
      expect(await cursorSizeFindings(fields, root, root, probe)).toEqual([]);
      expect(probe).not.toHaveBeenCalled();
    });

    it('is not read when the content or the project file turns the cursor off', async () => {
      expect(await cursorTrackRefusals(withViewport({}, { cursor: { visible: false } }), root, root)).toEqual([]);
      expect(
        await cursorTrackRefusals(withViewport({}), root, root, { evidence: { cursor: { visible: false } } })
      ).toEqual([]);
      await expect(
        bindChecked({ fields: withViewport({}), project: { evidence: { cursor: { visible: false } } } }, template, {
          root,
          base: root,
        })
      ).resolves.not.toHaveProperty('cursorTracks');
    });

    it('still reads the track of a side that shows its cursor, and the content wins over the project file', async () => {
      expect(await cursorTrackRefusals(withViewport({ cursor: { skin: 'arrow-light' } }), root, root)).toHaveLength(1);
      expect(
        await cursorTrackRefusals(withViewport({}, { cursor: { visible: true } }), root, root, {
          evidence: { cursor: { visible: false } },
        })
      ).toHaveLength(1);
    });

    // #260: a viewport switches the house visibility both ways.
    it('reads the track of a viewport that brings back a cursor the house hides', async () => {
      const house = { evidence: { cursor: { visible: false } } };

      expect(await cursorTrackRefusals(withViewport({ cursor: { visible: 'on' } }), root, root, house)).toHaveLength(1);
      expect(
        await cursorTrackRefusals(
          withViewport({ cursor: { visible: 'on' } }, { cursor: { visible: false } }),
          root,
          root
        )
      ).toHaveLength(1);
    });

    it('is not read for a viewport that switches its cursor off, or names skin none with visible on', async () => {
      expect(await cursorTrackRefusals(withViewport({ cursor: { visible: 'off' } }), root, root)).toEqual([]);
      expect(await cursorTrackRefusals(withViewport({ cursor: { visible: 'on', skin: 'none' } }), root, root)).toEqual(
        []
      );
    });
  });
});

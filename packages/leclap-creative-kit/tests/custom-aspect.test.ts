// A custom `global.aspect` "W:H" in the builders: parsed by the engine's own validator, framed by the engine's own
// authored frame, saved verbatim, and replaced by any named format.
import { describe, it, expect } from 'vitest';
import { authoredFrame } from 'ffmpeg-video-composer/src/core/resolution.ts';
import { authoredOrientation } from 'ffmpeg-video-composer/src/core/platforms.ts';
import {
  aspectInputError,
  authoredBoxOf,
  authoredKeyOf,
  commitAspectDraft,
  createAspectDraftStore,
  createPairFocus,
  aspectPartsOf,
  aspectPatch,
  buildDescriptor,
  formatPatch,
  resolutionOf,
  formatRatioLabel,
  frameKeyOf,
  frameKeyOfGlobal,
  baseOrientationOfGlobal,
  frameSizeOf,
  toEditorState,
  type TemplateDescriptor,
} from '../src/editor/templateEditorModel';

const base = {
  meta: { name: 'T' },
  sections: [{ name: 'a', type: 'color_background', options: { backgroundColor: '#000000', duration: 3 } }],
};

function load(global: Record<string, unknown>) {
  const descriptor = { ...base, global } as unknown as TemplateDescriptor;

  return toEditorState({ id: 't', name: 'T', description: '', orientation: 'landscape', descriptor });
}

describe('aspectInputError', () => {
  it('accepts integers within 1:4 to 4:1', () => {
    expect(aspectInputError('3', '1')).toBeUndefined();
    expect(aspectInputError('2', '5')).toBeUndefined();
    expect(aspectInputError('1000', '250')).toBeUndefined();
  });

  it('reports the engine codes', () => {
    expect(aspectInputError('', '4')?.code).toBe('aspect_invalid');
    expect(aspectInputError('1.5', '2')?.code).toBe('aspect_invalid');
    expect(aspectInputError('0', '2')?.code).toBe('aspect_invalid');
    expect(aspectInputError('1001', '1000')?.code).toBe('aspect_invalid');
    expect(aspectInputError('9', '1')?.code).toBe('aspect_out_of_range');
    expect(aspectInputError('1', '5')?.code).toBe('aspect_out_of_range');
  });
});

describe('frameKeyOf and frameSizeOf', () => {
  it('uses the aspect when set, reduced, and the format name when it is one', () => {
    expect(frameKeyOf(load({ aspect: '6:2' }))).toBe('3:1');
    expect(frameKeyOf(load({ aspect: '8:10' }))).toBe('feed');
    expect(frameKeyOf(load({ orientation: 'cinema' }))).toBe('cinema');
  });

  it.each(['3:1', '2:5', '1:4', '4:1', '5:4'])('%s sizes as the engine authored frame', (aspect) => {
    const [w, h] = authoredFrame(frameKeyOf(load({ aspect })));

    expect(frameSizeOf(frameKeyOf(load({ aspect })))).toEqual({ w, h });
  });

  it('3:1 is 2160x720 and 2:5 is 720x1800', () => {
    expect(frameSizeOf('3:1')).toEqual({ w: 2160, h: 720 });
    expect(frameSizeOf('2:5')).toEqual({ w: 720, h: 1800 });
  });
});

describe('aspectPatch', () => {
  it('saves the reduced ratio', () => {
    expect(aspectPatch('6', '2').aspect).toBe('3:1');
    expect(aspectPatch('08', '10').aspect).toBe('4:5');
  });

  it('saves the integers, drops a named extra format and follows the nearest base geometry', () => {
    const state = load({ orientation: 'feed' });
    const next = { ...state, ...aspectPatch('2', '5') };

    expect(next.aspect).toBe('2:5');
    expect(next.format).toBeUndefined();
    expect(next.orientation).toBe('portrait');
    expect(buildDescriptor(next).global?.aspect).toBe('2:5');
  });

  it('a named format replaces it', () => {
    const state = { ...load({}), ...aspectPatch('3', '1') };
    const next = { ...state, ...formatPatch(state, 'square') };

    expect(next.aspect).toBeUndefined();
    expect(buildDescriptor(next).global?.aspect).toBeUndefined();
  });

  it('round trips through the descriptor', () => {
    const state = { ...load({}), ...aspectPatch('3', '1') };

    expect(
      toEditorState({
        id: 't',
        name: 'T',
        description: '',
        orientation: 'landscape',
        descriptor: buildDescriptor(state),
      }).aspect
    ).toBe('3:1');
  });
});

describe('aspectPartsOf', () => {
  it('splits a saved aspect, else the current frame ratio', () => {
    expect(aspectPartsOf(load({ aspect: '3:1' }))).toEqual(['3', '1']);
    expect(aspectPartsOf(load({ orientation: 'cinema' }))).toEqual(['21', '9']);
  });
});

describe('descriptor-level helpers', () => {
  it('frameKeyOfGlobal: a custom aspect wins over orientation', () => {
    expect(frameKeyOfGlobal({ orientation: 'portrait', aspect: '6:2' })).toBe('3:1');
    expect(frameKeyOfGlobal({ orientation: 'feed' })).toBe('feed');
    expect(frameKeyOfGlobal({ aspect: '16:9' })).toBe('landscape');
    expect(frameKeyOfGlobal(undefined)).toBe('landscape');
  });

  it('baseOrientationOfGlobal follows the aspect', () => {
    expect(baseOrientationOfGlobal({ orientation: 'landscape', aspect: '2:5' })).toBe('portrait');
    expect(baseOrientationOfGlobal({ aspect: '3:1' })).toBe('landscape');
  });

  it('formatRatioLabel labels a custom key as W:H', () => {
    expect(formatRatioLabel('3:1')).toBe('3:1');
    expect(formatRatioLabel('feed')).toBe('4:5');
  });
});

describe('what the builder draws is what the engine authors', () => {
  const engineFrameOf = (state: ReturnType<typeof load>) => {
    const [w, h] = authoredFrame(authoredOrientation(buildDescriptor(state).global));

    return { w, h };
  };

  it.each(['landscape', 'portrait', 'square', 'feed', 'classic', 'cinema', 'tall'])('named %s', (orientation) => {
    const state = load({ orientation });

    expect(engineFrameOf(state)).toEqual(frameSizeOf(frameKeyOf(state)));
  });

  it.each([
    ['3', '1'],
    ['2', '5'],
    ['5', '4'],
    ['4', '5'],
    ['6', '2'],
    ['16', '9'],
  ])('custom %s:%s, from any starting format', (w, h) => {
    for (const orientation of ['landscape', 'feed', 'cinema', 'tall', 'square']) {
      const state = { ...load({ orientation }), ...aspectPatch(w, h) };

      expect(engineFrameOf(state)).toEqual(frameSizeOf(frameKeyOf(state)));
    }
  });

  it('exports a custom aspect without an orientation beside it, and reads it back', () => {
    const state = { ...load({ orientation: 'feed' }), ...aspectPatch('3', '1') };
    const global = buildDescriptor(state).global;

    expect(global?.aspect).toBe('3:1');
    expect(global?.orientation).toBeUndefined();

    const back = toEditorState({
      id: 't',
      name: 'T',
      description: '',
      orientation: 'landscape',
      descriptor: buildDescriptor(state),
    });

    expect(back.aspect).toBe('3:1');
    expect(frameKeyOf(back)).toBe('3:1');
  });

  it('a named format replaces the aspect and brings its orientation back', () => {
    const state = { ...load({}), ...aspectPatch('3', '1') };
    const next = { ...state, ...formatPatch(state, 'feed') };

    expect(buildDescriptor(next).global).toMatchObject({ orientation: 'feed' });
    expect(buildDescriptor(next).global?.aspect).toBeUndefined();
  });
});

describe('the default resolution follows the effective frame', () => {
  it.each([
    ['5', '4', '720p'],
    ['6', '5', '720p'],
    ['11', '10', '720p'],
    ['1', '1', '1080p'],
    ['3', '1', '720p'],
  ])('%s:%s defaults to %s', (w, h, expected) => {
    expect(resolutionOf({ ...load({}), ...aspectPatch(w, h) })).toBe(expected);
  });

  it('keeps 1080p for a square format', () => {
    expect(resolutionOf(load({ orientation: 'square' }))).toBe('1080p');
  });
});

describe('aspect drafts commit as one change', () => {
  const state = load({ aspect: '3:1' });

  it('a valid pair patches once, reduced, and the saved pair patches nothing', () => {
    expect(commitAspectDraft(state, { width: '5', height: '4' }).patch).toMatchObject({ aspect: '5:4' });
    expect(commitAspectDraft(state, { width: '6', height: '2' })).toEqual({});
    expect(commitAspectDraft(load({}), { width: '6', height: '2' }).patch?.aspect).toBe('3:1');
  });

  it('an intermediate or refused pair keeps the saved aspect and names the engine code', () => {
    expect(commitAspectDraft(state, { width: '', height: '1' })).toEqual({ error: 'aspect_invalid' });
    expect(commitAspectDraft(state, { width: '9', height: '1' })).toEqual({ error: 'aspect_out_of_range' });
  });

  it('a store keeps only a refused pair across a remount: a valid pending pair is not shown as saved', () => {
    const store = createAspectDraftStore();

    store.set('t', '3:1', { width: '9', height: '1' });
    expect(store.get('t', '3:1')).toEqual({ width: '9', height: '1' });
    expect(store.get('t', '3:1')).toEqual({ width: '9', height: '1' });

    store.set('t', '3:1', { width: '5', height: '4' });
    expect(store.get('t', '3:1')).toBeNull();
    expect(store.get('t', '3:1')).toBeNull();
  });

  it('a store drops a pair typed against another saved aspect, and clears per template', () => {
    const store = createAspectDraftStore();

    store.set('t', '3:1', { width: '9', height: '1' });
    expect(store.get('t', '5:4')).toBeNull();

    store.set('t', '3:1', { width: '9', height: '1' });
    store.clear('t');
    expect(store.get('t', '3:1')).toBeNull();
  });
});

describe('an imported orientation beside an aspect stays the authored frame', () => {
  const imported = () => load({ orientation: 'landscape', aspect: '3:1' });

  it('measures pixels in the engine authored frame and draws the output in the aspect frame', () => {
    const state = imported();
    const [w, h] = authoredFrame(authoredOrientation(buildDescriptor(state).global));

    expect(state.authoredBase).toBe('landscape');
    expect(frameKeyOf(state)).toBe('3:1');
    expect(authoredKeyOf(state)).toBe('landscape');
    expect(frameSizeOf(authoredKeyOf(state))).toEqual({ w: 1280, h: 720 });
    expect(frameSizeOf(authoredKeyOf(state))).toEqual({ w, h });
  });

  it('letterboxes the authored frame in the output as the engine does', () => {
    const box = authoredBoxOf('3:1', 'landscape');

    expect(box.width).toBeCloseTo(1280 / 2160);
    expect(box.left).toBeCloseTo(440 / 2160);
    expect(box.top).toBeCloseTo(0);
    expect(box.height).toBeCloseTo(1);
    expect(authoredBoxOf('3:1', '3:1')).toEqual({ left: 0, top: 0, width: 1, height: 1 });
    expect(authoredBoxOf('landscape', 'landscape')).toEqual({ left: 0, top: 0, width: 1, height: 1 });
  });

  it('round trips the explicit orientation, and a format or a new ratio clears it', () => {
    const state = imported();

    expect(buildDescriptor(state).global).toMatchObject({ orientation: 'landscape', aspect: '3:1' });

    const reopened = toEditorState({
      id: 't',
      name: 'T',
      description: '',
      orientation: 'landscape',
      descriptor: buildDescriptor(state),
    });

    expect(reopened.authoredBase).toBe('landscape');
    expect(buildDescriptor(reopened).global).toMatchObject({ orientation: 'landscape', aspect: '3:1' });

    const resized = { ...state, ...aspectPatch('5', '4') };

    expect(buildDescriptor(resized).global?.orientation).toBeUndefined();
    expect(authoredKeyOf(resized)).toBe('5:4');

    const named = { ...state, ...formatPatch(state, 'feed') };

    expect(buildDescriptor(named).global).toMatchObject({ orientation: 'feed' });
    expect(buildDescriptor(named).global?.aspect).toBeUndefined();
  });

  it('keeps the authored frame when the same ratio is committed again', () => {
    expect(commitAspectDraft(imported(), { width: '6', height: '2' })).toEqual({});
  });

  it('an aspect with a platform authors in the aspect frame; without an authored base the keys agree', () => {
    const state = {
      ...load({}),
      ...aspectPatch('3', '1'),
      motion: { platform: 'tiktok' as const },
    };

    expect(authoredKeyOf(state)).toBe('3:1');
    expect(authoredKeyOf(state)).toBe(frameKeyOf(state));
  });
});

describe('the Custom fields start from the current frame', () => {
  it.each([
    ['landscape', ['16', '9']],
    ['portrait', ['9', '16']],
    ['square', ['1', '1']],
    ['feed', ['4', '5']],
    ['classic', ['4', '3']],
    ['cinema', ['21', '9']],
    ['tall', ['2', '3']],
  ])('%s seeds %j', (orientation, expected) => {
    expect(aspectPartsOf(load({ orientation }))).toEqual(expected);
  });

  it("clicking Custom keeps the frame it was on (the seeded pair is the frame's ratio)", () => {
    for (const orientation of ['landscape', 'feed', 'cinema']) {
      const state = load({ orientation });
      const [w, h] = aspectPartsOf(state);
      const next = { ...state, ...aspectPatch(w, h) };

      expect(frameSizeOf(frameKeyOf(next))).toEqual(frameSizeOf(frameKeyOf(state)));
    }
  });
});

describe('the W/H pair commits when focus leaves it', () => {
  // A deferred call runs when `tick()` does: after the browser or the phone has moved focus to the next field.
  function rig() {
    const pending: Array<() => void> = [];
    const commits: number[] = [];
    const pair = createPairFocus(
      () => commits.push(1),
      (run) => pending.push(run)
    );

    const tick = () => {
      for (const run of pending.splice(0)) run();
    };

    return { pair, commits, tick };
  }

  it('moving from W to H (and back) commits nothing', () => {
    const { pair, commits, tick } = rig();

    pair.focus();
    pair.blur();
    pair.focus();
    tick();
    pair.blur();
    pair.focus();
    tick();

    expect(commits).toHaveLength(0);
  });

  it('leaving the pair commits once', () => {
    const { pair, commits, tick } = rig();

    pair.focus();
    pair.blur();
    expect(commits).toHaveLength(0);
    tick();

    expect(commits).toHaveLength(1);
  });

  it('Enter or Done commits at once', () => {
    const { pair, commits } = rig();

    pair.focus();
    pair.submit();

    expect(commits).toHaveLength(1);
  });
});

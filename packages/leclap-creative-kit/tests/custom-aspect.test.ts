// A custom `global.aspect` "W:H" in the builders: parsed by the engine's own validator, framed by the engine's own
// authored frame, saved verbatim, and replaced by any named format.
import { describe, it, expect } from 'vitest';
import { authoredFrame } from 'ffmpeg-video-composer/src/core/resolution.ts';
import {
  aspectInputError,
  aspectPartsOf,
  aspectPatch,
  buildDescriptor,
  formatPatch,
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

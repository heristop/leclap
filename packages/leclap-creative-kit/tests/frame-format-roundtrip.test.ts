// The builders choose the output format (global.orientation: landscape, portrait, square, feed, classic,
// cinema, tall) and the export resolution (global.resolution); both ride in the saved descriptor.
import { describe, it, expect } from 'vitest';
import {
  buildDescriptor,
  toEditorState,
  formatOf,
  withFormat,
  formatPatch,
  baseOrientationFor,
  formatRatioLabel,
  frameFormatFor,
  resolutionOf,
  selectableResolutions,
  FORMAT_CHOICES,
  type TemplateDescriptor,
} from '../src/editor/templateEditorModel';

const base = {
  meta: { name: 'T' },
  sections: [{ name: 'a', type: 'color_background', options: { backgroundColor: '#000000', duration: 3 } }],
};

function load(global: Record<string, unknown>, orientation: 'landscape' | 'portrait' | 'square' = 'landscape') {
  const descriptor = { ...base, global } as unknown as TemplateDescriptor;

  return toEditorState({ id: 't', name: 'T', description: '', orientation, descriptor });
}

describe('format and resolution in the editor model', () => {
  it('offers the seven named formats, base ones first', () => {
    expect(FORMAT_CHOICES).toEqual(['landscape', 'portrait', 'square', 'feed', 'classic', 'cinema', 'tall']);
  });

  it('opens a feed template as portrait geometry in a feed frame and saves it back', () => {
    const state = load({ orientation: 'feed' });

    expect(state.orientation).toBe('portrait');
    expect(formatOf(state)).toBe('feed');
    expect(buildDescriptor(state).global?.orientation).toBe('feed');
  });

  it('maps each new format to its base geometry', () => {
    const bases = { feed: 'portrait', tall: 'portrait', classic: 'landscape', cinema: 'landscape' } as const;

    for (const [format, orientation] of Object.entries(bases)) {
      expect(withFormat(load({}), format as keyof typeof bases)).toMatchObject({ orientation, format });
    }
  });

  it('a base pick clears the extra format', () => {
    const next = withFormat(load({ orientation: 'cinema' }), 'square');

    expect(next.orientation).toBe('square');
    expect(next.format).toBeUndefined();
    expect(buildDescriptor(next).global?.orientation).toBe('square');
  });

  it('saves and reloads the chosen resolution', () => {
    const state = { ...load({ orientation: 'portrait' }, 'portrait'), resolution: '1080p' as const };
    const saved = buildDescriptor(state);

    expect(saved.global?.resolution).toBe('1080p');
    expect(load(saved.global as Record<string, unknown>).resolution).toBe('1080p');
  });

  it('omits the resolution until one is chosen', () => {
    expect(buildDescriptor(load({})).global).not.toHaveProperty('resolution');
  });

  it('shows the engine default when none is set (square renders 1080p)', () => {
    expect(resolutionOf(load({}))).toBe('720p');
    expect(resolutionOf(load({ orientation: 'square' }, 'square'))).toBe('1080p');
  });

  it('lists only what the host renders: no 4k in the browser or on device', () => {
    expect(selectableResolutions('browser')).toEqual(['720p', '1080p']);
    expect(selectableResolutions('device')).toEqual(['720p', '1080p']);
  });

  it('keeps a custom global.aspect it has no control for', () => {
    const saved = buildDescriptor(load({ aspect: '5:4' }));

    expect(saved.global?.aspect).toBe('5:4');
  });

  it('picking a named format drops a custom aspect, which would win over it', () => {
    expect(buildDescriptor(withFormat(load({ aspect: '5:4' }), 'feed')).global).not.toHaveProperty('aspect');
  });
});

describe('formatPatch', () => {
  it('patches the base geometry, the extra format and a cleared aspect in one step', () => {
    expect(formatPatch(load({ aspect: '5:4' }), 'tall')).toEqual({
      orientation: 'portrait',
      format: 'tall',
      aspect: undefined,
    });
    expect(formatPatch(load({ orientation: 'cinema' }), 'portrait')).toEqual({
      orientation: 'portrait',
      format: undefined,
      aspect: undefined,
    });
  });
});

describe('the shared orientation helpers', () => {
  it('route every format to its base geometry', () => {
    expect(baseOrientationFor('feed')).toBe('portrait');
    expect(baseOrientationFor('tall')).toBe('portrait');
    expect(baseOrientationFor('classic')).toBe('landscape');
    expect(baseOrientationFor('cinema')).toBe('landscape');
    expect(baseOrientationFor('square')).toBe('square');
    expect(baseOrientationFor('3:1')).toBe('landscape');
    expect(baseOrientationFor(undefined, 'portrait')).toBe('portrait');
  });

  it('label a format with its real ratio', () => {
    expect(formatRatioLabel('feed')).toBe('4:5');
    expect(formatRatioLabel('cinema')).toBe('21:9');
    expect(frameFormatFor('feed')).toBe('feed');
    expect(frameFormatFor('nonsense')).toBe('landscape');
  });
});

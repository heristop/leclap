import { buildDescriptor, toEditorState } from '../model/templateEditorModel';
import { exportResolutionsFor } from '../orientationMeta';
import { draftDescriptor, importedEditorState } from './descriptor-io';

const current = toEditorState(null);
const file = (global: Record<string, unknown>) =>
  JSON.stringify({
    meta: { name: 'T' },
    global,
    sections: [{ name: 'a', type: 'color_background', options: { backgroundColor: '#000000', duration: 3 } }],
  });

describe('importedEditorState', () => {
  it('keeps a feed template as portrait geometry in a feed frame, and a square one square', () => {
    const feed = importedEditorState(file({ orientation: 'feed', resolution: '1080p' }), current);

    expect(feed.state).toMatchObject({ orientation: 'portrait', format: 'feed', resolution: '1080p' });
    expect(feed.resolutionClamped).toBe(false);
    expect(importedEditorState(file({ orientation: 'square' }), current).state.orientation).toBe('square');
  });

  it('clamps 4k to 1080p on device and says so', () => {
    const result = importedEditorState(file({ orientation: 'portrait', resolution: '4k' }), current);

    expect(result.state.resolution).toBe('1080p');
    expect(result.resolutionClamped).toBe(true);
    expect(buildDescriptor(result.state).global?.resolution).toBe('1080p');
  });

  it('keeps a 4k file at 4k where the device offers it (Android)', () => {
    const result = importedEditorState(
      file({ orientation: 'portrait', resolution: '4k' }),
      current,
      exportResolutionsFor('android')
    );

    expect(result.state.resolution).toBe('4k');
    expect(result.resolutionClamped).toBe(false);
  });

  it('rejects a file that is not a descriptor', () => {
    expect(() => importedEditorState(file({ orientation: 'nope' }), current)).toThrow();
  });
});

describe('draftDescriptor', () => {
  it('keeps the format but drops the export resolution', () => {
    const state = {
      ...current,
      orientation: 'portrait' as const,
      format: 'feed' as const,
      resolution: '1080p' as const,
    };
    const draft = draftDescriptor(state);

    expect(draft.global?.orientation).toBe('feed');
    expect(draft.global).not.toHaveProperty('resolution');
  });
});

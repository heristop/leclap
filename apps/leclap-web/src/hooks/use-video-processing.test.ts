// What the builder hands the render: an optional clip the viewer did not film turns its toggle off, and the
// clips of sections a toggle leaves out are not sent, so the clips still line up with the kept sections.
import { describe, expect, it, vi } from 'vitest';
import { APP_TEMPLATES_BY_ID } from '@leclap/creative-kit';
import type { Template } from '@/services/templateService';

vi.mock('@/application/usecases/coreCompilationService', () => ({ coreCompilationService: {} }));
vi.mock('@/lib/haptics', () => ({ haptic: vi.fn() }));

const { buildCompilationConfig, missingClips } = await import('./useVideoProcessing');

const fastCurious = {
  id: 'fast-curious',
  descriptor: APP_TEMPLATES_BY_ID['fast-curious']?.descriptor,
} as unknown as Template;

const c1 = new File(['1'], 'c1.mp4');
const c2 = new File(['2'], 'c2.mp4');
const c3 = new File(['3'], 'c3.mp4');

describe('buildCompilationConfig', () => {
  it('sends round_3=off and no clip for video_3 when it was not filmed', () => {
    const config = buildCompilationConfig({ video_1: c1, video_2: c2 }, { ...fastCurious, formData: {} });

    expect(config.formData.round_3).toBe('off');
    expect(config.files).toEqual([c1, c2]);
  });

  it('keeps a filmed optional clip and its toggle as answered', () => {
    const config = buildCompilationConfig(
      { video_1: c1, video_2: c2, video_3: c3 },
      { ...fastCurious, formData: { end_card: 'off' } }
    );

    expect(config.formData).toEqual({ end_card: 'off' });
    expect(config.files).toEqual([c1, c2, c3]);
  });

  it('leaves out the clips of dropped sections', () => {
    const config = buildCompilationConfig(
      { video_1: c1, video_2: c2, video_3: c3 },
      { ...fastCurious, formData: { round_3: 'off' } }
    );

    expect(config.formData.round_3).toBe('off');
    expect(config.files).toEqual([c1, c2]);
  });
});

// Clips go to the render by position against the `project_video` sections it keeps, so every gate the engine
// applies has to drop its clip here too, not only the `<toggle>=on` ones.
function gated(sections: unknown[], fields: Record<string, unknown>): Template {
  return { id: 'g', descriptor: { global: { fields }, sections } } as unknown as Template;
}

const toggle = { type: 'enum', options: ['on', 'off'], default: 'on' };

describe('buildCompilationConfig with gates the engine applies', () => {
  const a = new File(['a'], 'a.mp4');
  const b = new File(['b'], 'b.mp4');
  const c = new File(['c'], 'c.mp4');
  const d = new File(['d'], 'd.mp4');

  it('lines the later clips up behind an optional clip in the middle that was not filmed', () => {
    const template = gated(
      [
        { name: 'a', type: 'project_video' },
        { name: 'b', type: 'project_video', $when: 'extra=on' },
        { name: 'c', type: 'project_video' },
      ],
      { extra: toggle }
    );

    expect(buildCompilationConfig({ a, c }, { ...template, formData: {} }).files).toEqual([a, c]);
  });

  it('drops the clip of an inverse or enum gate that does not hold, and keeps the rest in order', () => {
    const template = gated(
      [
        { name: 'a', type: 'project_video' },
        { name: 'b', type: 'project_video', $when: 'cut=off' },
        { name: 'c', type: 'project_video' },
        { name: 'd', type: 'project_video', $when: 'mood=loud' },
      ],
      { cut: toggle, mood: { type: 'enum', options: ['calm', 'loud'], default: 'calm' } }
    );

    expect(buildCompilationConfig({ a, b, c, d }, { ...template, formData: {} }).files).toEqual([a, c]);
    expect(
      buildCompilationConfig({ a, b, c, d }, { ...template, formData: { cut: 'off', mood: 'loud' } }).files
    ).toEqual([a, b, c, d]);
  });
});

// The render needs footage for every clip it keeps, and only those: a template whose only clips are optional
// and unfilmed renders without any upload.
describe('missingClips', () => {
  it('names the kept clips without footage', () => {
    expect(missingClips({ video_1: c1 }, { ...fastCurious, formData: {} })).toEqual(['video_2']);
    expect(missingClips({ video_1: c1, video_2: c2 }, { ...fastCurious, formData: {} })).toEqual([]);
  });

  it('asks for nothing when every clip is optional and none is filmed', () => {
    const template = gated([{ name: 'b', type: 'project_video', $when: 'extra=on' }], { extra: toggle });

    expect(missingClips({}, { ...template, formData: {} })).toEqual([]);
  });
});

// What the builder hands the render: an optional clip the viewer did not film turns its toggle off, and the
// clips of sections a toggle leaves out are not sent, so the clips still line up with the kept sections.
import { describe, expect, it, vi } from 'vitest';
import { APP_TEMPLATES_BY_ID } from '@leclap/creative-kit';
import type { Template } from '@/services/templateService';

vi.mock('@/application/usecases/coreCompilationService', () => ({ coreCompilationService: {} }));
vi.mock('@/lib/haptics', () => ({ haptic: vi.fn() }));

const { buildCompilationConfig } = await import('./useVideoProcessing');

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

import { describe, expect, it } from 'vitest';
import type { TemplateDescriptor } from 'ffmpeg-video-composer/src/core/types.d.ts';
import { orientationOf } from '@/presentation/components/builder/editorPanels';
import type { Template } from '@/services/templateService';
import { recordingConfigFromDescriptor } from './recordingConfig';

const descriptor = (orientation: string) =>
  ({ global: { orientation }, sections: [{ name: 'v', type: 'project_video' }] }) as unknown as TemplateDescriptor;

describe('a new format records and previews in its base geometry', () => {
  it.each([
    ['feed', 'portrait'],
    ['tall', 'portrait'],
    ['classic', 'landscape'],
    ['cinema', 'landscape'],
    ['square', 'square'],
  ])('%s -> %s', (format, base) => {
    expect(recordingConfigFromDescriptor(descriptor(format)).orientation).toBe(base);
    expect(orientationOf({ descriptor: descriptor(format) } as unknown as Template)).toBe(base);
  });
});

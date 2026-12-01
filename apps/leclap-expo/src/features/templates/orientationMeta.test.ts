import { EXPORT_RESOLUTIONS, FORMAT_CHOICES, FORMAT_ICON, FORMAT_RATIO } from './orientationMeta';

describe('format picker metadata', () => {
  it('draws an icon and a ratio for every format the picker offers', () => {
    expect(FORMAT_CHOICES).toHaveLength(7);

    for (const format of FORMAT_CHOICES) {
      expect(FORMAT_ICON[format]).toBeTruthy();
      expect(FORMAT_RATIO[format]).toBeGreaterThan(0);
    }
  });

  it('offers 720p and 1080p on device: 4K is refused there', () => {
    expect(EXPORT_RESOLUTIONS).toEqual(['720p', '1080p']);
  });
});

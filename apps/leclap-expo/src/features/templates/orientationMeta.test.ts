import {
  EXPORT_RESOLUTIONS,
  EXPERIMENTAL_RESOLUTIONS,
  exportResolutionsFor,
  fourKFits,
  resolutionControlModel,
  FORMAT_CHOICES,
  FORMAT_ICON,
  FORMAT_RATIO,
  frameRatio,
  frameIcon as FORMAT_ICON_FOR,
  parseOrientation,
} from './orientationMeta';
import { formatRatioLabel } from './model/templateEditorModel';
import { templatePresentation } from './template-presentation';

describe('format picker metadata', () => {
  it('draws an icon and a ratio for every format the picker offers', () => {
    expect(FORMAT_CHOICES).toHaveLength(7);

    for (const format of FORMAT_CHOICES) {
      expect(FORMAT_ICON[format]).toBeTruthy();
      expect(FORMAT_RATIO[format]).toBeGreaterThan(0);
    }
  });

  it('offers 720p and 1080p on device: 4K is refused there unless the host opts in', () => {
    expect(EXPORT_RESOLUTIONS).toEqual(['720p', '1080p']);
  });

  it('adds 4K, marked experimental, on Android only (not measured on iOS)', () => {
    expect(exportResolutionsFor('android')).toEqual(['720p', '1080p', '4k']);
    expect(exportResolutionsFor('android', 'landscape')).toEqual(['720p', '1080p', '4k']);
    expect(exportResolutionsFor('ios')).toEqual(['720p', '1080p']);
    expect(exportResolutionsFor('web')).toEqual(['720p', '1080p']);
    expect(EXPERIMENTAL_RESOLUTIONS).toEqual(['4k']);
  });

  it.each(['landscape', 'portrait', 'square', 'feed', 'tall', 'classic', '2:1'] as const)(
    'offers 4K for a %s frame',
    (format) => {
      expect(fourKFits(format)).toBe(true);
      expect(exportResolutionsFor('android', format)).toContain('4k');
    }
  );

  it.each(['cinema', '4:1', '1:4'] as const)('does not offer 4K for a %s frame: OpenH264 would refuse it', (frame) => {
    expect(fourKFits(frame)).toBe(false);
    expect(exportResolutionsFor('android', frame)).toEqual(['720p', '1080p']);
  });
});

describe('the resolution picker model', () => {
  it('offers 4K, marked experimental, on Android for a frame that fits', () => {
    expect(resolutionControlModel('android', 'landscape', '4k')).toEqual({
      offered: ['720p', '1080p', '4k'],
      shown: '4k',
      hint: 'resolutionExperimental',
    });
    expect(resolutionControlModel('android', 'feed', '720p').hint).toBe('resolutionHelp');
  });

  it('hides 4K on iOS, and shows a 4K choice as 1080p', () => {
    expect(resolutionControlModel('ios', 'landscape', '1080p').offered).toEqual(['720p', '1080p']);
    expect(resolutionControlModel('ios', 'landscape', '4k')).toMatchObject({ shown: '1080p', hint: 'resolutionHelp' });
  });

  it('hides 4K for a frame OpenH264 refuses, says why, and shows 1080p', () => {
    for (const frame of ['cinema', '4:1']) {
      expect(resolutionControlModel('android', frame, '4k')).toEqual({
        offered: ['720p', '1080p'],
        shown: '1080p',
        hint: 'resolution4kTooWide',
      });
    }
  });
});

describe('every consumer of global.orientation understands the new formats', () => {
  it('records feed and tall as portrait, classic and cinema as landscape', () => {
    expect(parseOrientation('feed')).toBe('portrait');
    expect(parseOrientation('tall')).toBe('portrait');
    expect(parseOrientation('classic')).toBe('landscape');
    expect(parseOrientation('cinema')).toBe('landscape');
    expect(parseOrientation('square')).toBe('square');
    expect(parseOrientation(undefined)).toBe('portrait');
  });

  it('draws the real ratio, not the base one', () => {
    expect(FORMAT_RATIO.feed).toBeCloseTo(4 / 5);
    expect(FORMAT_RATIO.cinema).toBeCloseTo(21 / 9);
    expect(FORMAT_RATIO.tall).toBeCloseTo(2 / 3);
    expect(FORMAT_RATIO.classic).toBeCloseTo(4 / 3);
  });

  it('gives the card and masthead the format and its ratio label', () => {
    const template = (orientation: string) =>
      ({ name: 't', content: { global: { orientation }, sections: [] } }) as never;

    for (const [format, label] of [
      ['feed', '4:5'],
      ['cinema', '21:9'],
    ] as const) {
      const { orientation } = templatePresentation(template(format), 'en');

      expect(orientation).toBe(format);
      expect(formatRatioLabel(orientation)).toBe(label);
      expect(FORMAT_ICON_FOR(orientation)).toBeTruthy();
    }
  });
});

describe('frameRatio', () => {
  it('positions a 4:5 template on a 4:5 frame, and falls back to the base orientation', () => {
    expect(frameRatio('feed', 'portrait')).toBeCloseTo(0.8);
    expect(frameRatio(undefined, 'portrait')).toBeCloseTo(9 / 16);
    expect(frameRatio('cinema', 'landscape')).toBeCloseTo(21 / 9);
  });
});

describe('a custom aspect', () => {
  const template = (global: Record<string, unknown>) => ({ name: 't', content: { global, sections: [] } }) as never;

  it('is the card and masthead frame, labelled W:H, and wins over orientation', () => {
    const { orientation } = templatePresentation(template({ orientation: 'portrait', aspect: '6:2' }), 'en');

    expect(orientation).toBe('3:1');
    expect(formatRatioLabel(orientation)).toBe('3:1');
    expect(FORMAT_ICON_FOR(orientation)).toBeTruthy();
  });

  it('records by the nearest base orientation', () => {
    expect(parseOrientation('2:5')).toBe('portrait');
    expect(parseOrientation('3:1')).toBe('landscape');
  });

  it('positions overlays on the custom frame ratio', () => {
    expect(frameRatio('3:1', 'landscape')).toBeCloseTo(3);
    expect(frameRatio('2:5', 'portrait')).toBeCloseTo(0.4);
  });
});

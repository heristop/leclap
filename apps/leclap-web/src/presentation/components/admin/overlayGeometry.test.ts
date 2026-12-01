import { describe, it, expect } from 'vitest';
import { resolutionFactor, resolutionScale } from 'ffmpeg-video-composer/src/core/resolution.ts';
import { FORMAT_CHOICES } from './templateEditorModel';
import {
  refVideoHeight,
  previewFontPx,
  fontSizeFromPreview,
  clampFraction,
  fontSizeFromResize,
} from './overlayGeometry';

describe('overlayGeometry — refVideoHeight', () => {
  it('is the height of the frame the engine authors each format in', () => {
    expect(refVideoHeight('landscape')).toBe(720);
    expect(refVideoHeight('portrait')).toBe(1280);
    expect(refVideoHeight('square')).toBe(1080);
    expect(refVideoHeight('feed')).toBe(900);
    expect(refVideoHeight('classic')).toBe(720);
    expect(refVideoHeight('cinema')).toBe(720);
    expect(refVideoHeight('tall')).toBe(1080);
  });
});

describe('overlayGeometry — previewFontPx', () => {
  it('scales a video-px fontsize to the preview box height', () => {
    // 48 video-px at a 360px preview against a 720 reference = half size.
    expect(previewFontPx(48, 360, 'landscape')).toBe(24);
  });

  it('scales against the portrait reference height', () => {
    // 96 video-px at a 640px preview against a 1280 reference = half size.
    expect(previewFontPx(96, 640, 'portrait')).toBe(48);
  });
});

describe('overlayGeometry — fontSizeFromPreview', () => {
  it('back-computes a video-px fontsize from a dragged preview height', () => {
    expect(fontSizeFromPreview(24, 360, 'landscape')).toBe(48);
  });

  it('clamps below 8 and above 300', () => {
    expect(fontSizeFromPreview(0, 360, 'landscape')).toBe(8);
    expect(fontSizeFromPreview(10_000, 360, 'landscape')).toBe(300);
  });

  it('is the inverse of previewFontPx for in-range values', () => {
    for (const fontsize of [8, 24, 48, 100, 240, 300]) {
      const preview = previewFontPx(fontsize, 360, 'landscape');

      expect(fontSizeFromPreview(preview, 360, 'landscape')).toBe(fontsize);
    }
  });
});

describe('overlayGeometry — fontSizeFromResize', () => {
  it('grows the font when the pointer is dragged outward from the centre', () => {
    // Doubling the radial distance doubles the font size.
    expect(fontSizeFromResize(48, 100, 200)).toBe(96);
  });

  it('shrinks the font when the pointer is dragged toward the centre', () => {
    expect(fontSizeFromResize(48, 200, 100)).toBe(24);
  });

  it('keeps the font unchanged when the distance is unchanged', () => {
    expect(fontSizeFromResize(48, 150, 150)).toBe(48);
  });

  it('clamps to the [8, 300] authoring range', () => {
    expect(fontSizeFromResize(48, 100, 1)).toBe(8);
    expect(fontSizeFromResize(48, 100, 100_000)).toBe(300);
  });

  it('treats a zero grab distance as 1 to avoid dividing by zero', () => {
    expect(fontSizeFromResize(48, 0, 48)).toBe(300);
  });
});

describe('overlayGeometry — clampFraction', () => {
  it('returns the ratio within the box', () => {
    expect(clampFraction(50, 100)).toBe(0.5);
  });

  it('clamps below 0 and above 1', () => {
    expect(clampFraction(-20, 100)).toBe(0);
    expect(clampFraction(180, 100)).toBe(1);
  });
});

describe('overlayGeometry — preview size equals export size, per format', () => {
  it.each(FORMAT_CHOICES)("%s: the preview font fraction is the engine's at 720p and 1080p", (format) => {
    for (const resolution of ['720p', '1080p'] as const) {
      const [, frameH] = resolutionScale(format, resolution).split(':').map(Number);
      const exported = (48 * resolutionFactor(format, resolution)) / frameH;
      const previewH = 500;

      expect(previewFontPx(48, previewH, format) / previewH).toBeCloseTo(exported, 6);
    }
  });

  it.each(FORMAT_CHOICES)('%s: dragging back writes the authored fontsize', (format) => {
    const preview = previewFontPx(60, 400, format);

    expect(fontSizeFromPreview(preview, 400, format)).toBe(60);
  });
});

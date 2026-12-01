// Every preview measures against the engine's authored frame of the chosen format: images, effects, sugar text.
import { describe, expect, it } from 'vitest';
import { authoredFrame } from 'ffmpeg-video-composer/src/core/resolution.ts';
import { FORMAT_CHOICES } from '../templateEditorModel';
import { FRAME_SIZE } from '../editor/animationOverlay';
import { frameOf } from './fx-preview/fx-context';
import { resizeOverlay, resolveOverlayRect } from './imageAnimationDrag';
import { scaleFactor } from './sectionCanvasMediaBox';
import { readNaturalSize } from './useMediaNaturalSize';
import { ENGINE_FRAME, previewScale } from './sugarPreviewGeometry';

const NEW = ['classic', 'cinema', 'feed', 'tall'] as const;

describe('one authored frame per format', () => {
  it.each(FORMAT_CHOICES)('%s: images, effects and sugar read the engine frame', (format) => {
    const [w, h] = authoredFrame(format);

    expect(FRAME_SIZE[format]).toEqual({ w, h });
    expect(ENGINE_FRAME[format]).toEqual({ w, h });
    expect(frameOf(format)).toEqual({ width: w, height: h });
  });

  it('knows the new frames', () => {
    expect(FRAME_SIZE.classic).toEqual({ w: 960, h: 720 });
    expect(FRAME_SIZE.cinema).toEqual({ w: 1680, h: 720 });
    expect(FRAME_SIZE.feed).toEqual({ w: 720, h: 900 });
    expect(FRAME_SIZE.tall).toEqual({ w: 720, h: 1080 });
  });
});

describe.each(NEW)('%s preview geometry', (format) => {
  const { w, h } = FRAME_SIZE[format];

  it('sugar previewScale maps the authored height onto the preview height', () => {
    expect(previewScale(h / 2, format)).toBeCloseTo(0.5);
  });

  it('an image fills the preview frame at scale 1 and drag-resize round trips', () => {
    const frameRect = () => ({ width: w / 2 }) as DOMRect;
    const k = scaleFactor(frameRect, format);

    expect(k).toBeCloseTo(0.5);

    // A 100 px-wide drag on screen is 100 / k output px, so the written width equals the on-screen one back.
    const base = resolveOverlayRect('0:0', `${w / 2}:${h / 2}`, null, format);
    const resized = resizeOverlay({
      baseW: base.width,
      baseH: base.height,
      deltaX: 100 / k,
      deltaY: 0,
      orientation: format,
    });
    const written = Number(resized.scale.split(':')[0]);

    expect(written * k).toBeCloseTo(base.width * k + 100, 0);
  });
});

describe.each(FORMAT_CHOICES)('%s: an image keeps its own aspect', (format) => {
  it('170:-1 of a square logo is a 170 px square, whatever the frame (the engine scales by the image)', () => {
    expect(resolveOverlayRect('40:40', '170:-1', { w: 512, h: 512 }, format)).toMatchObject({
      width: 170,
      height: 170,
    });
    expect(resolveOverlayRect('40:40', '170:-1', { w: 400, h: 200 }, format)).toMatchObject({ width: 170, height: 85 });
  });

  it('an unscaled image is its natural size, not the frame', () => {
    expect(resolveOverlayRect('0:0', undefined, { w: 300, h: 120 }, format)).toMatchObject({ width: 300, height: 120 });
  });
});

describe('readNaturalSize', () => {
  it('resolves the decoded size of an image, and null when it fails to load', async () => {
    const make = (outcome: 'load' | 'error') =>
      class {
        naturalWidth = 640;
        naturalHeight = 480;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_url: string) {
          queueMicrotask(() => (outcome === 'load' ? this.onload?.() : this.onerror?.()));
        }
      };

    expect(await readNaturalSize('/a.png', make('load') as unknown as typeof Image)).toEqual({ w: 640, h: 480 });
    expect(await readNaturalSize('/a.png', make('error') as unknown as typeof Image)).toBeNull();
  });

  it('does not measure a video overlay (webm has no still size here)', async () => {
    expect(await readNaturalSize('/a.webm', class {} as unknown as typeof Image)).toBeNull();
  });
});

describe.each(FORMAT_CHOICES)('%s: the media box scale follows the measured frame', (format) => {
  it('is display px per authored px, and 1 only while the frame is unmeasured', () => {
    const { w } = FRAME_SIZE[format];

    expect(scaleFactor(() => ({ width: w / 4 }) as DOMRect, format)).toBeCloseTo(0.25);
    expect(scaleFactor(() => ({ width: 0 }) as DOMRect, format)).toBe(1);
    expect(scaleFactor(() => undefined, format)).toBe(1);
  });
});

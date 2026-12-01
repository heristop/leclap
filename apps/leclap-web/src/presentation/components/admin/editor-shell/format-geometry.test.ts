// Every preview measures against the engine's authored frame of the chosen format: images, effects, sugar text.
import { describe, expect, it } from 'vitest';
import { authoredFrame } from 'ffmpeg-video-composer/src/core/resolution.ts';
import { FORMAT_CHOICES } from '../templateEditorModel';
import { FRAME_SIZE } from '../editor/animationOverlay';
import { frameOf } from './fx-preview/fx-context';
import { resizeOverlay, resolveOverlayRect } from './imageAnimationDrag';
import { scaleFactor } from './sectionCanvasMediaBox';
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

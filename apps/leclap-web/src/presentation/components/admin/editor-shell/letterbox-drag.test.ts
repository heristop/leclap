// An imported landscape template in a 3:1 output: the engine writes the authored frame (1280x720) into a centred
// box of the 2160x720 canvas, so the preview is drawn at half scale (1080x360 output, a 640x360 authored box at
// left 220). A screen drag maps to the exact authored px the descriptor holds: images and shapes by the authored
// box scale, text overlays (fractions of the frame drawtext runs on) and background layers (iw/ih fractions) by
// the full output frame. The engine's side of each is pinned in tests/custom-aspect-builder-render.test.ts.
import { describe, expect, it } from 'vitest';
import {
  authoredBoxOf,
  authoredKeyOf,
  buildDescriptor,
  frameKeyOf,
  newOverlay,
  newSection,
  toEditorState,
  type EditorSection,
  type EditorState,
} from '../templateEditorModel';
import { clampFraction } from '../overlayGeometry';
import { movedGeometry } from '../editor/layerDrag';
import { moveOverlay } from './imageAnimationDrag';
import { scaleFactor } from './sectionCanvasMediaBox';
import { paddingBoxOf } from './frame-fit';

const OUTPUT = { left: 100, top: 50, width: 1080, height: 360 };

const imported = (): EditorState =>
  toEditorState({
    id: 't',
    name: 'T',
    description: '',
    orientation: 'landscape',
    descriptor: { global: { orientation: 'landscape', aspect: '3:1' }, sections: [] } as never,
  });

// The authored box the preview draws inside the output frame, as a client rect.
function authoredRect() {
  const box = authoredBoxOf(frameKeyOf(imported()), authoredKeyOf(imported()));

  return {
    left: OUTPUT.left + box.left * OUTPUT.width,
    width: box.width * OUTPUT.width,
    height: box.height * OUTPUT.height,
  };
}

describe('a drag in the letterboxed preview writes exact descriptor values', () => {
  it('draws the authored box at half scale, centred in the output', () => {
    const box = authoredRect();

    expect(box.width).toBeCloseTo(640);
    expect(box.height).toBeCloseTo(360);
    expect(box.left - OUTPUT.left).toBeCloseTo(220);
    expect(scaleFactor(() => ({ width: box.width }) as DOMRect, authoredKeyOf(imported()))).toBeCloseTo(0.5);
  });

  it('an image or shape moves by the screen delta over the authored scale', () => {
    const k = scaleFactor(() => ({ width: authoredRect().width }) as DOMRect, authoredKeyOf(imported()));
    const moved = moveOverlay({
      baseX: 100,
      baseY: 100,
      deltaX: 50 / k,
      deltaY: 20 / k,
      width: 200,
      height: 200,
      orientation: authoredKeyOf(imported()),
    });

    // 50 screen px at half scale are 100 authored px, 20 are 40: the same factor on both axes.
    expect(moved.position).toBe('200:140');
  });

  it('a text overlay moves by the screen delta over the OUTPUT frame, and the descriptor holds that fraction', () => {
    const state = imported();
    const section = newSection('color') as Extract<EditorSection, { kind: 'color' }>;
    const grabbed = 0.5;
    // The pointer is dragged 54 screen px right and 18 down from the overlay centre, measured on the output frame.
    const x = clampFraction(grabbed * OUTPUT.width + 54, OUTPUT.width);
    const y = clampFraction(grabbed * OUTPUT.height + 18, OUTPUT.height);
    const overlay = { ...newOverlay(), text: 'Hi', x, y };
    const descriptor = buildDescriptor({ ...state, sections: [{ ...section, overlays: [overlay] }] });
    const drawtext = JSON.stringify(descriptor.sections);

    expect(x).toBeCloseTo(0.55);
    expect(y).toBeCloseTo(0.55);
    // (w-text_w)*0.55 and (h-text_h)*0.55: fractions of the frame drawtext runs on, the full 2160x720 canvas.
    expect(drawtext).toContain('0.55');
  });

  it('a background layer moves by the screen delta over the OUTPUT frame, as iw/ih fractions', () => {
    // Dragged 54 px right and 18 down on the 1080x360 output: +5% on each axis from a layer at (10%, 20%).
    const pointerX = ((OUTPUT.left + 0.1 * OUTPUT.width + 54 - OUTPUT.left) / OUTPUT.width) * 100;
    const pointerY = ((OUTPUT.top + 0.2 * OUTPUT.height + 18 - OUTPUT.top) / OUTPUT.height) * 100;

    expect(movedGeometry(pointerX, pointerY, 30, 40)).toEqual({ x: 'iw*0.1500', y: 'ih*0.2500' });
  });
});

describe('the output frame is measured in its padding box', () => {
  // The frame has a 1px border: its border box is 1082x362 at (99,49), its children live in 1080x360 at (100,50).
  const borderBox = { left: 99, top: 49, width: 1082, height: 362 };

  it('drops the border from every side', () => {
    expect(paddingBoxOf(borderBox, 1, 1)).toEqual({ left: 100, top: 50, width: 1080, height: 360 });
  });

  it('a drag start at the padding-box origin is fraction 0, not a border-offset one', () => {
    const box = paddingBoxOf(borderBox, 1, 1);

    expect(clampFraction(100 - box.left, box.width)).toBe(0);
    expect(clampFraction(100 + 270 - box.left, box.width)).toBe(0.25);
    // Against the border box the same pointer would read a sub-pixel off.
    expect(clampFraction(100 + 270 - borderBox.left, borderBox.width)).not.toBe(0.25);
  });
});

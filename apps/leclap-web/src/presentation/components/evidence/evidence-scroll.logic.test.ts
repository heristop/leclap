import { describe, expect, it } from 'vitest';
import {
  EVIDENCE_STAGES,
  clipShare,
  evidenceBlockWindow,
  evidencePart,
  evidenceStageAt,
  evidenceStageWindow,
  ringBox,
} from './evidence-scroll.logic';

describe('evidence stages', () => {
  it('tiles the whole gesture in order, without gaps', () => {
    expect(EVIDENCE_STAGES.map(({ id }) => id)).toEqual(['diff', 'capture', 'template', 'render', 'play']);
    expect(EVIDENCE_STAGES[0].from).toBe(0);
    expect(EVIDENCE_STAGES.at(-1)?.to).toBe(1);

    for (const [index, stage] of EVIDENCE_STAGES.entries()) {
      expect(stage.to).toBeGreaterThan(stage.from);

      if (index > 0) expect(stage.from).toBe(EVIDENCE_STAGES[index - 1].to);
    }
  });

  it('finds the stage a progress falls in, clamping past either end', () => {
    expect(evidenceStageAt(-0.5)).toBe('diff');
    expect(evidenceStageAt(0)).toBe('diff');
    expect(evidenceStageAt(evidenceStageWindow('template').from)).toBe('template');
    expect(evidenceStageAt(0.999)).toBe('play');
    expect(evidenceStageAt(1.5)).toBe('play');
  });

  it('cuts a share of a stage', () => {
    const { from, to } = evidenceStageWindow('capture');
    const half = evidencePart('capture', 0.5, 1);

    expect(half.from).toBeCloseTo(from + (to - from) / 2);
    expect(half.to).toBeCloseTo(to);
  });
});

describe('clipShare', () => {
  it('holds the first frame until the render starts, then runs to the end', () => {
    const { from } = evidenceStageWindow('render');

    expect(clipShare(0)).toBe(0);
    expect(clipShare(from)).toBe(0);
    expect(clipShare((from + 1) / 2)).toBeCloseTo(0.5);
    expect(clipShare(1)).toBe(1);
    expect(clipShare(2)).toBe(1);
  });
});

describe('evidenceBlockWindow', () => {
  it('lets the last stacked block carry both the render and the inline player', () => {
    expect(evidenceBlockWindow('diff')).toEqual(evidenceStageWindow('diff'));
    expect(evidenceBlockWindow('render')).toEqual({ from: evidenceStageWindow('render').from, to: 1 });
  });
});

describe('ringBox', () => {
  it('places a highlight in the frame as shares of the capture', () => {
    expect(ringBox({ x: 1024, y: 768, w: 204.8, h: 153.6 })).toEqual({
      left: '50%',
      top: '50%',
      width: '10%',
      height: '10%',
    });
  });

  it('keeps a ring on the frame edge a margin inside it, so it never runs into the card’s border', () => {
    // The after capture's cart drawer: 44 px from the top and 34 px from the right of a 2048×1536 recording.
    const box = ringBox({ x: 1212, y: 44, w: 802, h: 772 });

    expect(parseFloat(box.top)).toBeGreaterThanOrEqual(5);
    expect(parseFloat(box.left) + parseFloat(box.width)).toBeLessThanOrEqual(95);
  });
});

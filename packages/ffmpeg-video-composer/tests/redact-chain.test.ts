import { describe, expect, it } from 'vitest';
import { RedactListSchema, RedactRectSchema } from '@/schemas/redact.schemas';
import { outwardRect, redactChain, redactFilter } from '@/editor/presets/redact-chain';

// The redact chain pixelates rects of the capture, in capture pixels, rounded outward to even pixels.

const CAPTURE = { width: 100, height: 100 };

describe('outwardRect', () => {
  it('rounds x/y down and x+w/y+h up to even pixels', () => {
    expect(outwardRect({ x: 3, y: 5, w: 10, h: 7 }, CAPTURE)).toEqual({ x: 2, y: 4, w: 12, h: 8 });
  });

  it('clamps to the capture edge, never past it', () => {
    expect(outwardRect({ x: 95, y: 0, w: 10, h: 4 }, CAPTURE)).toEqual({ x: 94, y: 0, w: 6, h: 4 });
  });

  it('keeps an already even rect as it is', () => {
    expect(outwardRect({ x: 10, y: 20, w: 30, h: 40 }, CAPTURE)).toEqual({ x: 10, y: 20, w: 30, h: 40 });
  });

  it('throws redact_outside_capture for a rect fully outside', () => {
    expect(() => outwardRect({ x: 100, y: 10, w: 8, h: 8 }, CAPTURE)).toThrow(/redact_outside_capture/);
    expect(() => outwardRect({ x: 10, y: 120, w: 8, h: 8 }, CAPTURE)).toThrow(/redact_outside_capture/);
  });
});

describe('redactChain', () => {
  const label = { in: 'src', out: 'dst' };

  it('is empty for no rect', () => {
    expect(redactChain([], CAPTURE, 16, label)).toEqual([]);
  });

  it('uses only split, crop, scale, overlay and format', () => {
    const text = redactChain(
      [
        { x: 10, y: 10, w: 40, h: 20 },
        { x: 50, y: 60, w: 30, h: 30 },
      ],
      CAPTURE,
      16,
      label
    ).join(';');
    const names = [...text.matchAll(/(?:^|[,;\]])([a-z]+)=/g)].map((m) => m[1]);

    expect(new Set(names)).toEqual(new Set(['split', 'crop', 'scale', 'overlay']));
    expect(text).toContain('[src]split=3');
    expect(text.indexOf('flags=area')).toBeGreaterThan(-1);
    expect(text.indexOf('flags=neighbor')).toBeGreaterThan(text.indexOf('flags=area'));
    expect(text.endsWith('[dst]')).toBe(true);
  });

  it('downscales to ceil(w/block) x ceil(h/block), then back up by the block', () => {
    const text = redactChain([{ x: 10, y: 10, w: 40, h: 20 }], CAPTURE, 16, label).join(';');

    expect(text).toContain('crop=40:20:10:10,scale=3:2:flags=area,scale=48:32:flags=neighbor,crop=40:20:0:0');
    expect(text).toContain('overlay=10:10');
  });

  it('numbers the block against the outward rect', () => {
    const text = redactChain([{ x: 3, y: 5, w: 10, h: 7 }], CAPTURE, 4, label).join(';');

    expect(text).toContain('crop=12:8:2:4,scale=3:2:flags=area');
  });
});

describe('redactFilter', () => {
  it('is null without a rect', () => {
    expect(redactFilter({}, CAPTURE)).toBeNull();
    expect(redactFilter({ redact: [] }, CAPTURE)).toBeNull();
  });

  it('is a sub-graph filter with the default block of 16', () => {
    const filter = redactFilter({ redact: [{ x: 10, y: 10, w: 40, h: 20 }] }, CAPTURE);

    expect(filter?.graph?.length).toBeGreaterThan(1);
    expect(JSON.stringify(filter?.graph)).toContain('"3:2:flags=area"');
  });

  it('honours redactBlock', () => {
    const filter = redactFilter({ redact: [{ x: 0, y: 0, w: 40, h: 20 }], redactBlock: 8 }, CAPTURE);

    expect(JSON.stringify(filter?.graph)).toContain('"5:3:flags=area"');
  });

  it('throws redact_unavailable when the capture size is unknown', () => {
    expect(() => redactFilter({ redact: [{ x: 0, y: 0, w: 4, h: 4 }] }, undefined)).toThrow(/redact_unavailable/);
  });
});

describe('redact schemas', () => {
  it('accepts strict integer rects', () => {
    expect(RedactRectSchema.safeParse({ x: 0, y: 0, w: 1, h: 1 }).success).toBe(true);
    expect(RedactRectSchema.safeParse({ x: -1, y: 0, w: 1, h: 1 }).success).toBe(false);
    expect(RedactRectSchema.safeParse({ x: 0, y: 0, w: 0, h: 1 }).success).toBe(false);
    expect(RedactRectSchema.safeParse({ x: 0.5, y: 0, w: 1, h: 1 }).success).toBe(false);
    expect(RedactRectSchema.safeParse({ x: 0, y: 0, w: 1, h: 1, extra: 1 }).success).toBe(false);
  });

  it('caps the list at 8', () => {
    const rect = { x: 0, y: 0, w: 2, h: 2 };

    expect(RedactListSchema.safeParse(Array(8).fill(rect)).success).toBe(true);
    expect(RedactListSchema.safeParse(Array(9).fill(rect)).success).toBe(false);
  });
});

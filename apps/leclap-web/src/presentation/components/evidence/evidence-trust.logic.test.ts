import { describe, expect, it } from 'vitest';
import { TRUST_PROOF, digestGroups, widthShare } from './evidence-trust.logic';

describe('digest groups', () => {
  it('cuts a sha256 into eight groups of eight, in order', () => {
    const groups = digestGroups(TRUST_PROOF.render.manifestDigest);

    expect(groups).toHaveLength(8);
    expect(groups.every((group) => group.length === 8)).toBe(true);
    expect(groups.join('')).toBe(TRUST_PROOF.render.manifestDigest);
  });

  it('keeps a short tail as its own last group', () => {
    expect(digestGroups('abcdef0123', 4)).toEqual(['abcd', 'ef01', '23']);
  });
});

describe('width share', () => {
  it('is a measured width over its box, clamped to the box', () => {
    expect(widthShare(296, 592)).toBe(0.5);
    expect(widthShare(0, 592)).toBe(0);
    expect(widthShare(700, 592)).toBe(1);
    expect(widthShare(-4, 592)).toBe(0);
  });
});

describe('the trust proof', () => {
  it('records the same digest in the manifest and for the file', () => {
    const { manifestDigest, fileDigest } = TRUST_PROOF.render;

    expect(manifestDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(fileDigest).toBe(manifestDigest);
  });

  it('measures the shipped description inside its box, on at most the allowed lines', () => {
    const { box, maxLines, shipped } = TRUST_PROOF.copy;

    expect(shipped.length).toBeLessThanOrEqual(maxLines);
    expect(shipped.every(({ px }) => px <= box)).toBe(true);
  });

  it('refuses the longer draft for running one line over', () => {
    const { maxLines, draft } = TRUST_PROOF.copy;

    expect(draft.lines).toBe(maxLines + 1);
    expect(draft.message).toBe(`before desc: ${draft.lines} lines > ${maxLines} allowed`);
  });

  it('renders every frame with no model call', () => {
    expect(TRUST_PROOF.render.frames).toBe(369);
    expect(TRUST_PROOF.render.tokens).toBe(0);
  });
});

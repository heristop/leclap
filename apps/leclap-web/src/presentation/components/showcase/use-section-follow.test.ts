import { describe, expect, it } from 'vitest';
import { anchoredScrollTarget } from './use-section-follow';

// The landing's template stage follows its lit lines the showcase's way, but holds them a third of the way down
// with the line above for context, on every beat, so a jump mid-stage lands with the right lines in place.
const VIEW = { height: 300, scrollHeight: 900, line: 20 };

describe('anchoredScrollTarget', () => {
  it('holds a short block a third of the way down', () => {
    expect(anchoredScrollTarget(VIEW, 400, 440)).toBe(400 - 100);
  });

  it('never scrolls above the top or past the end', () => {
    expect(anchoredScrollTarget(VIEW, 40, 60)).toBe(0);
    expect(anchoredScrollTarget(VIEW, 880, 900)).toBe(600);
  });

  it('shows the head of a block taller than the panel, with the line above it', () => {
    expect(anchoredScrollTarget(VIEW, 300, 700)).toBe(300 - 20);
  });

  it('keeps a block that fits whole on screen when a third would push its foot out', () => {
    expect(anchoredScrollTarget(VIEW, 300, 520)).toBe(520 - 300 + 20);
  });
});

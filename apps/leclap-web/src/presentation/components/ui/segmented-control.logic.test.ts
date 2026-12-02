import { describe, expect, it } from 'vitest';
import { steppedIndex } from './segmented-control.logic';

describe('steppedIndex', () => {
  it('moves one tab with the arrows, wrapping at both ends', () => {
    expect(steppedIndex(1, 4, 'ArrowRight')).toBe(2);
    expect(steppedIndex(1, 4, 'ArrowLeft')).toBe(0);
    expect(steppedIndex(3, 4, 'ArrowRight')).toBe(0);
    expect(steppedIndex(0, 4, 'ArrowLeft')).toBe(3);
  });

  it('jumps to the ends with Home and End', () => {
    expect(steppedIndex(2, 4, 'Home')).toBe(0);
    expect(steppedIndex(1, 4, 'End')).toBe(3);
  });

  it('leaves every other key to the browser', () => {
    expect(steppedIndex(2, 4, 'Enter')).toBeNull();
    expect(steppedIndex(2, 4, 'ArrowDown')).toBeNull();
  });
});

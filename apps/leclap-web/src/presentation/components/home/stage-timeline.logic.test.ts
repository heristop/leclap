import { describe, expect, it } from 'vitest';
import { notchAt, type Notch } from './stage-timeline.logic';

const NOTCHES: readonly Notch[] = [
  { id: 'a', at: 0.1, label: 'A' },
  { id: 'b', at: 0.4, label: 'B' },
  { id: 'c', at: 0.8, label: 'C' },
];

describe('notchAt', () => {
  it('gives the first notch below them all', () => {
    expect(notchAt(NOTCHES, 0)).toBe('a');
    expect(notchAt(NOTCHES, -3)).toBe('a');
  });

  it('gives a notch exactly on it, and keeps it until the next', () => {
    expect(notchAt(NOTCHES, 0.4)).toBe('b');
    expect(notchAt(NOTCHES, 0.79)).toBe('b');
  });

  it('gives the last notch past them all', () => {
    expect(notchAt(NOTCHES, 1)).toBe('c');
    expect(notchAt(NOTCHES, 12)).toBe('c');
  });

  it('gives the first notch for a progress that is not a number', () => {
    expect(notchAt(NOTCHES, Number.NaN)).toBe('a');
  });
});

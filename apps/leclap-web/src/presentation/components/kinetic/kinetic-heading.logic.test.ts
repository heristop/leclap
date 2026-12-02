import { describe, expect, it } from 'vitest';
import { alignText } from './kinetic-heading.logic';

describe('alignText', () => {
  it('maps left to text-left', () => {
    expect(alignText('left')).toBe('text-left');
  });

  it('maps center to text-center', () => {
    expect(alignText('center')).toBe('text-center');
  });

  it('maps responsive to centered on mobile, left at lg+', () => {
    expect(alignText('responsive')).toBe('text-center lg:text-left');
  });
});

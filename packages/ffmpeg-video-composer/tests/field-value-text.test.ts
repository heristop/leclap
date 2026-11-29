// A field value as a person reads it, for form placeholders and previews: never `[object Object]`.
import { describe, expect, it } from 'vitest';
import { fieldValueText } from '@/core/fields/value-text';

describe('fieldValueText', () => {
  it('writes text and numbers as they are', () => {
    expect(fieldValueText('Hello')).toBe('Hello');
    expect(fieldValueText(3)).toBe('3');
  });

  it('joins a list of scalars with commas', () => {
    expect(fieldValueText(['desktop', 'mobile', 2])).toBe('desktop, mobile, 2');
  });

  it('writes a list of objects and an object as JSON', () => {
    expect(fieldValueText([{ name: 'desktop' }])).toBe('[{"name":"desktop"}]');
    expect(fieldValueText({ from: 1, duration: 4 })).toBe('{"from":1,"duration":4}');
  });

  it('is empty for nothing', () => {
    expect(fieldValueText(undefined)).toBe('');
  });
});

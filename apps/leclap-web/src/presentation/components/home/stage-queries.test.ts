import { describe, expect, it } from 'vitest';
import { STAGE_TALL, STAGE_WIDE } from './stage-queries';

describe('stage queries', () => {
  it('says the same thing as the media queries the stylesheets read', () => {
    expect(STAGE_WIDE).toBe('(min-width: 64rem)');
    expect(STAGE_TALL).toBe('(min-height: 37.5rem)');
  });
});

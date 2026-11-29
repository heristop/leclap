import { describe, expect, it } from 'vitest';
import { PORTRAIT_PROMO_QUERY, promoOrientation } from './promo-orientation.logic';

describe('PORTRAIT_PROMO_QUERY', () => {
  it('targets phone-width screens held upright', () => {
    expect(PORTRAIT_PROMO_QUERY).toContain('(orientation: portrait)');
    expect(PORTRAIT_PROMO_QUERY).toContain('(max-width: 767px)');
  });
});

describe('promoOrientation', () => {
  it('plays the portrait cuts while the query matches', () => {
    expect(promoOrientation(true)).toBe('portrait');
  });

  it('plays the landscape cuts everywhere else', () => {
    expect(promoOrientation(false)).toBe('landscape');
  });
});

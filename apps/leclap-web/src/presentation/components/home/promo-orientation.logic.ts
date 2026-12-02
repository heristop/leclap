// Which cut of the landing's film a screen gets. It has a landscape cut and a 9:16 portrait one, laid out for a
// phone held upright: on such a screen the portrait cut fills the column at full height instead of playing as a
// 16:9 strip. Tablets and anything wider keep the landscape cut, and a phone turned sideways goes back to it.
export type PromoOrientation = 'landscape' | 'portrait';

/** Phone-width screens held upright. */
export const PORTRAIT_PROMO_QUERY = '(orientation: portrait) and (max-width: 767px)';

export const promoOrientation = (portraitMatches: boolean): PromoOrientation =>
  portraitMatches ? 'portrait' : 'landscape';

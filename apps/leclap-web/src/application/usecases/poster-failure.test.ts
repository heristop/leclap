import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en/process.json';
import { footerDropped, posterFailureKey } from './poster-failure';

const posterError = (code: string) => Object.assign(new Error('x'), { name: 'PosterError', code });

describe('posterFailureKey', () => {
  it('says the core has no WebP encoder', () => {
    expect(posterFailureKey(posterError('poster_webp_unavailable'))).toBe('export.posterErrors.webp');
  });

  it('gives any other poster failure the general message', () => {
    expect(posterFailureKey(posterError('poster_failed'))).toBe('export.posterErrors.failed');
    expect(posterFailureKey(new Error('boom'))).toBe('export.posterErrors.failed');
    expect(posterFailureKey(null)).toBe('export.posterErrors.failed');
  });

  it('points at keys the English bundle has', () => {
    expect(en.export.posterErrors.webp).toBeTruthy();
    expect(en.export.posterErrors.failed).toBeTruthy();
  });
});

describe('footerDropped', () => {
  it('spots the engine warning that left the footer out', () => {
    expect(
      footerDropped([
        'a font of the poster footer could not be read (no network or font cache): the poster has no footer',
      ])
    ).toBe(true);
    expect(footerDropped(['the poster footer needs `loadHtmlWasm`: the poster has no footer'])).toBe(true);
  });

  it('ignores the other warnings', () => {
    expect(footerDropped(['poster time 9s is past the end of the video (4.00s): using the last frame'])).toBe(false);
    expect(footerDropped([])).toBe(false);
  });
});

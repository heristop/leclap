import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_PAGES } from '@/config/sample-pages';
import { LOCALE_CODES, LOCALIZED_ROUTES } from '@/config/site';
import { SHOWCASE_SAMPLES } from '@/presentation/components/showcase/catalog';
import { USE_CASES, sampleHref } from './use-cases';

const publicDir = join(import.meta.dirname, '../../../../public');

const homeBundle = async (language: string) =>
  (await import(`../../../i18n/locales/${language}/home.json`)).default as {
    useCases: { items: Record<string, { title: string; body: string }> };
  };

describe('use cases', () => {
  // The lead takes a whole row, the others go two or four to a row: any other count leaves a card alone.
  it('fills its rows, each use case once', () => {
    expect((USE_CASES.length - 1) % 4).toBe(0);
    expect(new Set(USE_CASES.map(({ id }) => id)).size).toBe(USE_CASES.length);
  });

  // Every card is backed by a sample the repo actually renders, or by a page of the site: no invented customers or
  // capabilities.
  it('points every card at a sample in the showcase catalog or at a page of the site', () => {
    const ids = new Set(SHOWCASE_SAMPLES.map(({ id }) => id));
    const paths = new Set<string>(LOCALIZED_ROUTES.map(({ path }) => path));

    for (const { id, sample, page } of USE_CASES) {
      expect(page === undefined ? ids.has(sample) : paths.has(page), id).toBe(true);
    }
  });

  it('shows real posters that are on disk', () => {
    for (const { id, posters } of USE_CASES) {
      expect(posters.length, id).toBeGreaterThan(0);

      for (const { src } of posters) {
        expect(src, id).toMatch(
          /^\/(videos\/showcase|videos\/home\/evidence|images\/concept|images\/use-cases)\/[\w-]+\.webp$/
        );
        expect(existsSync(join(publicDir, src)), src).toBe(true);
      }
    }
  });

  // A preview is a second image the card fetches only while it plays: small, on disk, and never a poster's file.
  it('keeps every animated preview small and apart from the posters', () => {
    const posters = new Set(USE_CASES.flatMap(({ posters: list }) => list.map(({ src }) => src)));
    const previews = USE_CASES.flatMap(({ preview }) => preview ?? []);

    expect(previews.length).toBeGreaterThan(0);

    for (const src of previews) {
      expect(src).toMatch(/^\/images\/use-cases\/[\w-]+-loop\.webp$/);
      expect(posters.has(src), src).toBe(false);
      expect(statSync(join(publicDir, src)).size, src).toBeLessThan(250_000);
    }
  });

  it('leaves the three-format card on its stills', () => {
    expect(USE_CASES.find(({ id }) => id === 'formats')?.preview).toBeUndefined();
  });

  it('is titled and described in every language', async () => {
    for (const language of LOCALE_CODES) {
      const { useCases } = await homeBundle(language);

      for (const { id } of USE_CASES) {
        expect(useCases.items[id]?.title, `${language} ${id}`).toBeTruthy();
        expect(useCases.items[id]?.body, `${language} ${id}`).toBeTruthy();
      }
    }
  });
});

describe('the lead use case', () => {
  // The hero sells the engine to agents, so the agent's own job leads: first, and the only card with a film.
  it('is the pull request evidence card, first in the list', () => {
    expect(USE_CASES[0].id).toBe('evidence');
    expect(USE_CASES.filter(({ film }) => film).map(({ id }) => id)).toEqual(['evidence']);
  });

  it('plays a short loop that opens on its poster, on disk and light enough for the landing', () => {
    const [{ film = '', posters }] = USE_CASES;

    expect(film.replace(/\.mp4$/, '.webp')).toBe(posters[0].src);
    expect(existsSync(join(publicDir, film)), film).toBe(true);
    expect(statSync(join(publicDir, film)).size, film).toBeLessThan(400_000);
  });
});

describe('use case pages', () => {
  it('sends the pull request evidence card to its own page', () => {
    expect(USE_CASES.find(({ id }) => id === 'evidence')?.page).toBe('/evidence');
  });

  it('sends the autotrim card to its own page, beside the other talking-head cards', () => {
    const ids = USE_CASES.map(({ id }) => id);

    expect(USE_CASES.find(({ id }) => id === 'autotrim')?.page).toBe('/autotrim');
    expect(ids[ids.indexOf('autotrim') - 1]).toBe('captions');
  });
});

describe('sampleHref', () => {
  it('opens a sample with a watch page on that page', () => {
    const [page] = SAMPLE_PAGES;

    expect(sampleHref(page.id)).toBe(page.path);
  });

  it('opens any other sample in the showcase dialog', () => {
    expect(sampleHref('html-card')).toBe('/showcase?sample=html-card');
  });
});

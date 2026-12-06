import { describe, expect, it } from 'vitest';
import { LOCALE_CODES } from '@/config/site';
import { EVIDENCE_CAPABILITIES } from './evidence-capabilities';

type Bundle = Record<string, { title: string; items: Record<string, { title: string; body: string }> }>;

const capabilitiesBundle = async (language: string) =>
  (await import(`../../../i18n/locales/${language}/showcase.json`)).default.evidencePage.capabilities.groups as Bundle;

describe('evidence capabilities', () => {
  it('lists the cursor, the sound, the privacy and the brand, in that order', () => {
    expect(EVIDENCE_CAPABILITIES.map(({ id }) => id)).toEqual(['cursor', 'sound', 'privacy', 'brand']);
  });

  it('lays each group out in two to four columns, as many as it has items up to four', () => {
    for (const { items, columns } of EVIDENCE_CAPABILITIES) {
      expect(columns).toBe(Math.min(Math.max(items.length, 2), items.length > 4 ? 3 : 4));
    }
  });

  it('names each capability once', () => {
    const ids = EVIDENCE_CAPABILITIES.flatMap(({ items }) => items.map(({ id }) => id));

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      'glide',
      'click',
      'text',
      'override',
      'image',
      'synthesize',
      'clickSound',
      'music',
      'redact',
      'selectors',
      'house',
      'theme',
      'logoBeat',
      'looks',
    ]);
  });

  it('is titled and described in every language', async () => {
    for (const language of LOCALE_CODES) {
      const groups = await capabilitiesBundle(language);

      for (const { id, items } of EVIDENCE_CAPABILITIES) {
        expect(groups[id]?.title, `${language} ${id}`).toBeTruthy();

        for (const item of items) {
          expect(groups[id]?.items[item.id]?.title, `${language} ${item.id}`).toBeTruthy();
          expect(groups[id]?.items[item.id]?.body, `${language} ${item.id}`).toBeTruthy();
        }
      }
    }
  });
});

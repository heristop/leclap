import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALE_CODES } from '@/config/site';
import { EVIDENCE_CLIPS } from './evidence-clips';

const publicDir = join(import.meta.dirname, '../../../../public');
const clipPath = (file: string, extension: string) => join(publicDir, 'videos/home/evidence', `${file}.${extension}`);

const pageBundle = async (language: string) =>
  (await import(`../../../i18n/locales/${language}/showcase.json`)).default.evidencePage as {
    clips: { items: Record<string, { title: string; body: string }> };
  };

describe('evidence clips', () => {
  it('ships each clip and its poster, re-encoded small enough for the page', () => {
    for (const { file } of EVIDENCE_CLIPS) {
      expect(existsSync(clipPath(file, 'webp')), file).toBe(true);
      expect(statSync(clipPath(file, 'mp4')).size, file).toBeLessThan(1_100_000);
    }
  });

  // Both renders are shipped: #202's desktop clip, then #217's desktop-and-phone clip, each linked to its pull request.
  it('links every render to the pull request that shipped it', () => {
    expect(EVIDENCE_CLIPS.map(({ id, pr }) => ({ id, pr }))).toEqual([
      { id: 'shipped', pr: 202 },
      { id: 'phone', pr: 217 },
    ]);
  });

  it('is titled and described in every language', async () => {
    for (const language of LOCALE_CODES) {
      const { clips } = await pageBundle(language);

      for (const { id } of EVIDENCE_CLIPS) {
        expect(clips.items[id]?.title, `${language} ${id}`).toBeTruthy();
        expect(clips.items[id]?.body, `${language} ${id}`).toBeTruthy();
      }
    }
  });
});

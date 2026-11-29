import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALE_CODES } from '@/config/site';
import { EVIDENCE_CLIPS } from './evidence-clips';

const repoDir = join(import.meta.dirname, '../../../../../..');
const publicDir = join(repoDir, 'apps/leclap-web/public');

const pageBundle = async (language: string) =>
  (await import(`../../../i18n/locales/${language}/showcase.json`)).default.evidencePage as {
    clips: { items: Record<string, { title: string; body: string }> };
  };

describe('evidence clips', () => {
  // Every clip is one this repo actually shipped on a pull request: no invented examples.
  it('comes from an original under .github/pr-media', () => {
    for (const { id, source } of EVIDENCE_CLIPS) {
      expect(existsSync(join(repoDir, '.github/pr-media', source)), id).toBe(true);
    }
  });

  it('ships its clip and its poster', () => {
    for (const { file } of EVIDENCE_CLIPS) {
      expect(existsSync(join(publicDir, 'videos/home/evidence', `${file}.mp4`)), file).toBe(true);
      expect(existsSync(join(publicDir, 'videos/home/evidence', `${file}.webp`)), file).toBe(true);
    }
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

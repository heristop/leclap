import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALE_CODES } from '@/config/site';
import { EVIDENCE_CLIPS } from './evidence-clips';

const publicDir = join(import.meta.dirname, '../../../../public');
const clipPath = (file: string, extension: string) => join(publicDir, 'videos/home/evidence', `${file}.${extension}`);

const pageBundle = async (language: string) =>
  (await import(`../../../i18n/locales/${language}/showcase.json`)).default.evidencePage as {
    clips: { preview: string; items: Record<string, { title: string; body: string }> };
  };

describe('evidence clips', () => {
  it('ships each clip and its poster, re-encoded small enough for the page', () => {
    for (const { file } of EVIDENCE_CLIPS) {
      expect(existsSync(clipPath(file, 'webp')), file).toBe(true);
      expect(statSync(clipPath(file, 'mp4')).size, file).toBeLessThan(1_100_000);
    }
  });

  // The strip shows one render that exists and one mockup of what comes next; the mockup never passes as shipped.
  it('links the shipped render to its pull request and keeps the preview unlinked', () => {
    const [shipped, preview] = EVIDENCE_CLIPS;

    expect(EVIDENCE_CLIPS).toHaveLength(2);
    expect(shipped).toMatchObject({ id: 'shipped', pr: 202, preview: false });
    expect(preview).toMatchObject({ id: 'preview', preview: true });
    expect(preview.pr).toBeUndefined();
  });

  it('is titled and described in every language, with the preview named as one', async () => {
    for (const language of LOCALE_CODES) {
      const { clips } = await pageBundle(language);

      expect(clips.preview, language).toBeTruthy();

      for (const { id } of EVIDENCE_CLIPS) {
        expect(clips.items[id]?.title, `${language} ${id}`).toBeTruthy();
        expect(clips.items[id]?.body, `${language} ${id}`).toBeTruthy();
      }
    }
  });
});

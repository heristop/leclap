import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALE_CODES } from '@/config/site';
import { EVIDENCE_CLIPS } from './evidence-clips';

const publicDir = join(import.meta.dirname, '../../../../public');
const clipPath = (file: string, extension: string) => join(publicDir, 'videos/home/evidence', `${file}.${extension}`);

const pageBundle = async (language: string) =>
  (await import(`../../../i18n/locales/${language}/showcase.json`)).default.evidencePage as {
    clips: { items: Record<string, { kind: string; title: string; when: string; body: string }> };
  };

describe('evidence clips', () => {
  it('ships each clip and its poster, re-encoded small enough for the page', () => {
    for (const { file } of EVIDENCE_CLIPS) {
      expect(existsSync(clipPath(file, 'webp')), file).toBe(true);
      expect(statSync(clipPath(file, 'mp4')).size, file).toBeLessThan(1_100_000);
    }
  });

  it('ships the compare render and the walkthrough render, with no pull request attached', () => {
    expect(EVIDENCE_CLIPS.map(({ id, file }) => ({ id, file }))).toEqual([
      { id: 'phone', file: 'shop-123-desktop-phone' },
      { id: 'walkthrough', file: 'shop-123-walkthrough' },
    ]);
    expect(EVIDENCE_CLIPS.map(({ kind }) => kind)).toEqual(['compare', 'walkthrough']);

    for (const clip of EVIDENCE_CLIPS) {
      expect(clip).not.toHaveProperty('pr');
    }
  });

  it('is a 16:9 frame, so the page can reserve its box', () => {
    for (const { width, height } of EVIDENCE_CLIPS) {
      expect(width / height).toBeCloseTo(16 / 9, 2);
    }
  });

  it('is titled and described in every language', async () => {
    for (const language of LOCALE_CODES) {
      const { clips } = await pageBundle(language);

      for (const { id } of EVIDENCE_CLIPS) {
        expect(clips.items[id]?.title, `${language} ${id}`).toBeTruthy();
        expect(clips.items[id]?.kind, `${language} ${id}`).toBeTruthy();
        expect(clips.items[id]?.when, `${language} ${id}`).toBeTruthy();
        expect(clips.items[id]?.body, `${language} ${id}`).toBeTruthy();
      }
    }
  });
});

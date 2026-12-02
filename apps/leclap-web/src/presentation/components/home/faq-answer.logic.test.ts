import { describe, expect, it } from 'vitest';
import { FAQ_CODE, FAQ_IDS } from '@/config/faq';
import { LOCALE_CODES } from '@/config/site';
import { splitCode } from './faq-answer.logic';

const bundles = import.meta.glob<{ faq: { items: Record<string, { q: string; a: string }> } }>(
  '@/i18n/locales/*/home.json',
  { eager: true, import: 'default' }
);
const answersOf = (id: string) =>
  Object.entries(bundles).map(([path, home]) => ({ path, answer: home.faq.items[id].a }));

describe('splitCode', () => {
  it('leaves an answer without literals as one prose run', () => {
    expect(splitCode('No. Nothing is uploaded.', [])).toEqual([{ text: 'No. Nothing is uploaded.', code: false }]);
  });

  it('cuts the literals out in reading order and keeps every character', () => {
    const answer = 'Run npx x init, then npm install and npm run render here.';
    const parts = splitCode(answer, ['npm run render', 'npx x init', 'npm install']);

    expect(parts).toEqual([
      { text: 'Run ', code: false },
      { text: 'npx x init', code: true },
      { text: ', then ', code: false },
      { text: 'npm install', code: true },
      { text: ' and ', code: false },
      { text: 'npm run render', code: true },
      { text: ' here.', code: false },
    ]);
    expect(parts.map(({ text }) => text).join('')).toBe(answer);
  });

  it('prefers the longer literal where two start at the same place', () => {
    expect(splitCode('Add @leclap/mcp now', ['@leclap', '@leclap/mcp'])).toEqual([
      { text: 'Add ', code: false },
      { text: '@leclap/mcp', code: true },
      { text: ' now', code: false },
    ]);
  });

  it('ignores a literal the answer does not contain', () => {
    expect(splitCode('Plain words.', ['npm install'])).toEqual([{ text: 'Plain words.', code: false }]);
  });

  it('ends on the literal without an empty prose run', () => {
    expect(splitCode('Use libx264', ['libx264'])).toEqual([
      { text: 'Use ', code: false },
      { text: 'libx264', code: true },
    ]);
  });
});

describe('FAQ_CODE', () => {
  it('reads every locale bundle', () => {
    expect(Object.keys(bundles)).toHaveLength(LOCALE_CODES.length);
  });

  // The literals are commands and identifiers, so no translation may reword them: a missing one would silently
  // lose its code styling in that language.
  it.each(FAQ_IDS.flatMap((id) => (FAQ_CODE[id] ?? []).map((literal) => [id, literal] as const)))(
    '%s keeps "%s" verbatim in every language',
    (id, literal) => {
      for (const { path, answer } of answersOf(id)) {
        expect(answer, path).toContain(literal);
      }
    }
  );
});

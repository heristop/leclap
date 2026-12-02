import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The scroll's ease-out cubic has one name, --ease-scroll, beside the three shared curves in index.css; the
// landing's stylesheets read the token instead of typing the curve out again.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const LITERAL = /cubic-bezier\(\s*0\.33,\s*1,\s*0\.68,\s*1\s*\)/;
// Every stylesheet beside the landing's sections, so one added later is held to the token too.
const STYLESHEETS = [
  ...readdirSync(new URL('.', import.meta.url))
    .filter((file) => file.endsWith('.css'))
    .map((file) => `./${file}`),
  '../evidence/evidence-trust.css',
];

describe('the scroll easing token', () => {
  it('is defined once, in index.css', () => {
    const index = read('../../../index.css');

    expect(index.match(/--ease-scroll:\s*cubic-bezier\(0\.33, 1, 0\.68, 1\)/g)).toHaveLength(1);
  });

  it('is what the landing stylesheets use, never the literal curve', () => {
    for (const path of STYLESHEETS.filter((file) => existsSync(new URL(file, import.meta.url)))) {
      expect(read(path), path).not.toMatch(LITERAL);
    }
  });
});

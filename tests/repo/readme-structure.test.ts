import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');

describe('README structure', () => {
  // A reader decides in the first screenful. The demo has to beat the prose to it.
  it('shows the demo before the comparison', () => {
    const demo = readme.indexOf('## 🎥 Demo');
    const why = readme.indexOf('## 🆚 How it compares');
    expect(demo, 'demo section missing').toBeGreaterThan(-1);
    expect(why, 'How it compares section missing').toBeGreaterThan(-1);
    expect(demo).toBeLessThan(why);
  });

  // Asserting on the prose is vacuous: the intro already name-drops the alternatives. Assert on the table
  // itself, so deleting it turns this red. leclap.dev/compare/remotion links to this section's anchor.
  it('carries a comparison table naming the alternatives people already know', () => {
    const why = readme.indexOf('## 🆚 How it compares');
    expect(why, 'How it compares section missing').toBeGreaterThan(-1);

    const lines = readme.slice(why).split('\n');
    const headerIndex = lines.findIndex(
      (line) =>
        line.startsWith('|') && line.includes('Remotion') && line.includes('editly') && line.includes('fluent-ffmpeg')
    );
    expect(headerIndex, 'comparison table header row missing').toBeGreaterThan(-1);

    const columns = lines[headerIndex]
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    expect(columns, 'one column per alternative, plus the criterion column').toHaveLength(5);
    expect(columns.join(' '), 'LeClap needs its own column').toContain('LeClap');

    // a markdown table header is followed by its alignment separator
    expect(lines[headerIndex + 1], 'header row is not a table header').toMatch(/^\|[\s:|-]+\|$/);

    const rows: string[] = [];
    for (const line of lines.slice(headerIndex + 2)) {
      if (!line.startsWith('|')) break;
      rows.push(line);
    }
    expect(rows.length, 'the table has to actually compare something').toBeGreaterThanOrEqual(3);
  });

  // The film is a poster that links to the page playing it, so a newer cut only swaps one image and one link.
  // No GIFs anywhere in the README.
  it('links the film from a poster, with no GIF', () => {
    const demo = readme.slice(readme.indexOf('## 🎥 Demo'));
    expect(demo).toMatch(/<a href="https:\/\/leclap\.dev\/[^"]*"><img src="[^"]+\.webp"/);
    expect(readme).not.toMatch(/\.gif\b/i);
  });

  // The opening is the definition, and the three pillars follow in order before the comparison.
  it('opens with the definition and states the three pillars before the comparison', () => {
    const firstText = readme
      .replace(/<[^>]+>/g, '')
      .split('\n')
      .find((line) => /\w/.test(line));
    expect(firstText).toMatch(/^\*\*LeClap is the deterministic video engine for AI agents\.\*\*/);

    const why = readme.indexOf('## 🧭 Why LeClap');
    const comparison = readme.indexOf('## 🆚 How it compares');
    const pillars = ['**1. A template engine.**', '**2. Deterministic.**', '**3. AI-driven.**'].map((pillar) =>
      readme.indexOf(pillar)
    );

    expect(why).toBeGreaterThan(-1);
    expect([why, ...pillars, comparison].every((index) => index > -1)).toBe(true);
    expect([why, ...pillars, comparison]).toEqual([why, ...pillars, comparison].sort((a, b) => a - b));
    expect(readme).toContain('per\nplatform, not across platforms');
    expect(readme).toContain('leclap verify out.mp4.manifest.json --rerender');
    expect(readme).toContain('"--media-dir"');
  });

  // The concept loop sits right under the definition, inline (animated WebP, no GIF), stored outside LFS so
  // GitHub renders it without an attachment upload.
  it('shows the concept loop right after the definition, with alt text that states it', () => {
    const definition = readme.indexOf('**LeClap is the deterministic video engine for AI agents.**');
    const loop = readme.indexOf('<img src=".github/media/concept.webp"');
    const badges = readme.indexOf('[![CI]');

    expect(loop).toBeGreaterThan(definition);
    expect(loop).toBeLessThan(badges);
    expect(readme.slice(loop).split('\n')[0]).toMatch(/alt="[^"]*template[^"]*timeline[^"]*portrait[^"]*digest/);
    expect(existsSync(join(repoRoot, '.github/media/concept.webp'))).toBe(true);
    expect(readFileSync(join(repoRoot, '.gitattributes'), 'utf8')).toContain('.github/media/** -filter');
  });

  // A reader matches their own job in the grid right after "Why LeClap": six to eight real samples, each a
  // thumbnail that opens it on leclap.dev, and the one factual reference line.
  it('lists the use cases after Why LeClap, each a real showcase thumbnail linking to its sample', () => {
    const why = readme.indexOf('## 🧭 Why LeClap');
    const section = readme.indexOf('## 🧰 What people build with it');
    const demo = readme.indexOf('## 🎥 Demo');

    expect(why).toBeGreaterThan(-1);
    expect([why, section, demo]).toEqual([why, section, demo].sort((a, b) => a - b));

    const grid = readme.slice(section, demo);
    const cards = [
      ...grid.matchAll(/<a href="(https:\/\/leclap\.dev\/showcase[^"]*)"><img src="([^"]+\.webp)"[^>]*width="240"/g),
    ];

    expect(cards.length).toBeGreaterThanOrEqual(6);
    expect(cards.length).toBeLessThanOrEqual(8);

    for (const [, , src] of cards) {
      expect(existsSync(join(repoRoot, src)), src).toBe(true);
    }

    expect(grid).toContain('<sub>USED AT &nbsp;—&nbsp; <b>Carrefour</b></sub>');
  });

  it('spells the brand LeClap everywhere', () => {
    expect(readme).not.toMatch(/\bLeclap\b|\bleClap\b|\bLECLAP\b/);
  });
});

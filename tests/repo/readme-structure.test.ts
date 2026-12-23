import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TemplateDescriptorSchema } from '../../packages/ffmpeg-video-composer/src/schemas/section.schemas';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');

describe('README structure', () => {
  // A reader decides in the first screenful. The demo has to beat the prose to it.
  it('opens on the demo, before any other section', () => {
    expect(readme.match(/^## .*$/m)?.[0]).toBe('## 🎥 Demo');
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

  // GitHub turns an attachment URL alone on its line into a player; any other video URL stays a link. No GIFs
  // anywhere in the README.
  it('plays the film inline, with no GIF', () => {
    const [demo] = readme.slice(readme.indexOf('## 🎥 Demo')).split('\n## ');
    expect(demo).toMatch(/^https:\/\/github\.com\/user-attachments\/assets\/[0-9a-f-]+$/m);
    expect(readme).not.toMatch(/\.gif\b/i);
  });

  // The template is the product, so a reader has to be able to paste this one and render it.
  it('shows a valid template next to its renders, right after the demo', () => {
    const sections = [...readme.matchAll(/^## .*$/gm)].map(([heading]) => heading);
    expect(sections[1]).toBe('## 🧩 What a template looks like');

    const [section] = readme.slice(readme.indexOf(sections[1])).split('\n## ');
    const json = section.match(/```json\n([\s\S]*?)\n```/)?.[1] ?? '';
    expect(TemplateDescriptorSchema.safeParse(JSON.parse(json))).toMatchObject({ success: true });
    expect(section).toContain('.github/media/template-action.webp');
    expect(section).toContain('.github/media/template-cut.webp');
  });

  it('shows the library call', () => {
    expect(readme).toContain("import { compile, loadConfig } from 'ffmpeg-video-composer';");
  });

  // The name, then the definition; the three pillars follow in order before the comparison.
  it('opens with the name and the definition, and states the three pillars before the comparison', () => {
    const [title, definition] = readme
      .replace(/<[^>]+>/g, '')
      .split('\n')
      .filter((line) => /\w/.test(line));
    expect(title).toBe('# LeClap');
    expect(definition).toMatch(/^\*\*Build one video template\. Reuse it across coding agents\.\*\*/);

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

  it('illustrates the template engine below the header badges, with descriptive alt text', () => {
    const loop = readme.indexOf('<img src=".github/media/concept.webp"');
    const badges = readme.indexOf('[![CI]');
    const templateEngine = readme.indexOf('**1. A template engine.**');
    const determinism = readme.indexOf('**2. Deterministic.**');

    expect(loop).toBeGreaterThan(badges);
    expect(loop).toBeGreaterThan(templateEngine);
    expect(loop).toBeLessThan(determinism);
    expect(readme.slice(loop).split('\n')[0]).toMatch(/alt="[^"]*template[^"]*timeline[^"]*portrait[^"]*digest/);
    expect(existsSync(join(repoRoot, '.github/media/concept.webp'))).toBe(true);
    expect(readFileSync(join(repoRoot, '.gitattributes'), 'utf8')).toContain('.github/media/** -filter');
  });

  // A reader matches their own job in the grid right after "Why LeClap": six to eight real samples, each a
  // thumbnail that opens it on leclap.dev.
  it('lists the use cases after Why LeClap, each a real showcase thumbnail linking to its sample', () => {
    const why = readme.indexOf('## 🧭 Why LeClap');
    const section = readme.indexOf('## 🧰 What people build with it');
    const next = readme.indexOf('## 🤖 Connect an agent');

    expect(why).toBeGreaterThan(-1);
    expect([why, section, next]).toEqual([why, section, next].sort((a, b) => a - b));

    const grid = readme.slice(section, next);
    const cards = [
      ...grid.matchAll(/<a href="(https:\/\/leclap\.dev\/showcase[^"]*)"><img src="([^"]+\.webp)"[^>]*width="240"/g),
    ];

    expect(cards.length).toBeGreaterThanOrEqual(6);
    expect(cards.length).toBeLessThanOrEqual(8);

    for (const [, , src] of cards) {
      expect(existsSync(join(repoRoot, src)), src).toBe(true);
    }
  });

  it('spells the brand LeClap everywhere', () => {
    expect(readme).not.toMatch(/\bLeclap\b|\bleClap\b|\bLECLAP\b/);
  });
});

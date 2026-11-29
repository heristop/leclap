import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  markdownText,
  parsePrBlockFlag,
  prBlock,
  prBlockInputFrom,
  prBlockPathFor,
  type PrBlockInput,
} from '../src/pr-block';

const base = { ticket: 'SHOP-482', summary: 'Add to cart is now a button', viewports: ['desktop', 'mobile'] };

describe('pr block', () => {
  it('writes the GitHub video as a bare attachment placeholder on its own line', () => {
    expect(prBlock({ ...base, host: 'github' })).toBe(
      '### Evidence: SHOP-482\n\nAdd to cart is now a button\n\nBefore and after on desktop and mobile.\n\n{{VIDEO_URL}}\n'
    );
  });

  it('writes the GitLab inline video Markdown', () => {
    expect(prBlock({ ...base, host: 'gitlab' })).toContain('\n![Evidence video: SHOP-482]({{VIDEO_URL}})\n');
  });

  it('never links an image to the video on GitHub', () => {
    expect(prBlock({ ...base, host: 'github', preview: true })).not.toContain('({{VIDEO_URL}})');
  });

  it('puts the preview above the video when one was written', () => {
    const block = prBlock({ ...base, host: 'github', preview: true });

    expect(block.indexOf('![Before and after, looping]({{PREVIEW_URL}})')).toBeGreaterThan(-1);
    expect(block.indexOf('{{PREVIEW_URL}}')).toBeLessThan(block.indexOf('\n{{VIDEO_URL}}'));
  });

  it('leaves the preview out when none was written', () => {
    expect(prBlock({ ...base, host: 'gitlab' })).not.toContain('PREVIEW_URL');
  });

  it('joins the viewports as prose', () => {
    const line = (viewports: string[]) => prBlock({ host: 'github', ticket: 'T-1', viewports }).split('\n')[2];

    expect(line(['desktop'])).toBe('Before and after on desktop.');
    expect(line(['desktop', 'tablet', 'mobile'])).toBe('Before and after on desktop, tablet and mobile.');
    expect(line([])).toBe('Before and after.');
  });

  it('stays between three and five lines, with no table and no task list', () => {
    const inputs: PrBlockInput[] = [
      { host: 'github', ticket: 'T-1', viewports: ['desktop'] },
      { ...base, host: 'gitlab', preview: true },
    ];

    for (const input of inputs) {
      const lines = prBlock(input)
        .split('\n')
        .filter((line) => line.trim() !== '');

      expect(lines.length).toBeGreaterThanOrEqual(3);
      expect(lines.length).toBeLessThanOrEqual(5);
      expect(lines.some((line) => line.startsWith('|') || line.startsWith('- ['))).toBe(false);
    }
  });

  it('keeps content copy from becoming Markdown', () => {
    expect(markdownText('a | b `c` [x](y) <b>\n# d')).toBe('a \\| b \\`c\\` \\[x\\]\\(y\\) &lt;b&gt; # d');
    expect(prBlock({ ...base, host: 'github', ticket: 'T-1](http://x)' })).not.toContain('](http://x)');
    expect(markdownText('{{VIDEO_URL}}')).not.toContain('{{');
  });

  it('parses --pr-block per host and names the file after the output', () => {
    expect(parsePrBlockFlag('gitlab')).toBe('gitlab');
    expect(parsePrBlockFlag(undefined)).toBeUndefined();
    expect(() => parsePrBlockFlag(true)).toThrow('--pr-block takes the host: github or gitlab');
    expect(() => parsePrBlockFlag('other')).toThrow('--pr-block takes the host: github or gitlab');
    expect(prBlockPathFor('out/evidence.mp4')).toBe(path.join('out', 'evidence.pr.md'));
  });

  it('reads the ticket, the summary and the viewport names from the content', () => {
    const fields = { ticket: 'SHOP-1', summary: 'S', viewports: [{ name: 'desktop' }, { name: 'mobile' }] };

    expect(prBlockInputFrom('github', fields)).toEqual({
      host: 'github',
      ticket: 'SHOP-1',
      summary: 'S',
      viewports: ['desktop', 'mobile'],
    });
    expect(() => prBlockInputFrom('github', {})).toThrow('--pr-block needs a ticket in the content');
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Reveal } from './reveal';

describe('Reveal', () => {
  it('ships its content visible in the static HTML: nothing is hidden before a script runs', () => {
    const html = renderToStaticMarkup(
      <Reveal step={2}>
        <p>Stays readable</p>
      </Reveal>
    );

    expect(html).toContain('Stays readable');
    expect(html).toContain('class="reveal"');
    expect(html).not.toContain('data-reveal');
    expect(html).not.toMatch(/opacity|visibility|hidden/);
    expect(html).toContain('--reveal-step:2');
  });
});

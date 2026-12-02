// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { KineticHeading } from './kinetic-heading';

const textOf = (html: string): string => html.replace(/<[^>]+>/g, '');

// A heading copied or read as plain text must come out as its sentence, not one word per line: the words
// flow inline with real spaces between them, never as flex items (which innerText breaks onto lines).
describe('KineticHeading', () => {
  it('keeps the words as one spaced sentence in the plain-text heading', () => {
    const html = renderToStaticMarkup(<KineticHeading as="h1" plainText phrases text="Same template. Same video." />);

    expect(textOf(html)).toBe('Same template. Same video.');
    expect(html).not.toMatch(/class="[^"]*\bflex\b/);
  });

  it('spaces the hidden words too, behind the label', () => {
    const html = renderToStaticMarkup(<KineticHeading as="h1" text="Design System" />);

    expect(html).toContain('aria-label="Design System"');
    expect(textOf(html)).toBe('Design System');
    expect(html).not.toMatch(/class="[^"]*\bflex\b/);
  });

  it('stresses the marked words in the accent and keeps the marks out of the text', () => {
    const html = renderToStaticMarkup(
      <KineticHeading as="h1" plainText phrases text="*Same JSON*, same video. *No code.*" />
    );

    expect(textOf(html)).toBe('Same JSON, same video. No code.');
    expect(html).toContain('<span class="kinetic-accent">JSON</span>,');
    expect(html).toContain('<span class="kinetic-accent">code.</span>');
    expect(html).not.toContain('*');
  });

  it('labels a hidden-word heading with its text, marks removed', () => {
    const html = renderToStaticMarkup(<KineticHeading as="h2" text="*Same* video" />);

    expect(html).toContain('aria-label="Same video"');
  });
});

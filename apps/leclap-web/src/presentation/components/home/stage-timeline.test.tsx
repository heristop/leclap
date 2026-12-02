// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StageTimeline } from './stage-timeline';

const NOTCHES = [
  { id: 'clip', at: 0, label: 'Show the clip' },
  { id: 'name', at: 0.16, label: 'Show the name' },
  { id: 'role', at: 0.3, label: 'Show the role' },
];

const render = (current: string) =>
  renderToStaticMarkup(<StageTimeline notches={NOTCHES} current={current} onSeek={() => {}} label="Beats" />);

describe('StageTimeline', () => {
  it('makes every notch a button named by its label', () => {
    const html = render('clip');

    expect(html.match(/<button\b/g)).toHaveLength(3);
    for (const { label } of NOTCHES) expect(html).toMatch(new RegExp(`<button[^>]*aria-label="${label}"`));
  });

  it('marks the current notch, and only it, as the current step', () => {
    const html = render('name');

    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toMatch(
      /<button[^>]*aria-current="step"[^>]*aria-label="Show the name"|<button[^>]*aria-label="Show the name"[^>]*aria-current="step"/
    );
  });

  it('names the timeline as a whole', () => {
    expect(render('clip')).toContain('aria-label="Beats"');
  });
});

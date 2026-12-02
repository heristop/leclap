// @vitest-environment node
// Static markup of the template stage as the prerender ships it: finished, unpinned, every caption in the page.
// The t() keys are not type-checked, so this also guards the stage's new English strings.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import home from '@/i18n/locales/en/home.json';
import { DETERMINISM_RUNS } from './determinism-runs.logic';
import { DeterminismSection } from './determinism-section';

beforeAll(async () => {
  await i18n.init({ lng: 'en', fallbackLng: 'en', ns: ['home'], defaultNS: 'home', resources: { en: { home } } });
});

const render = () =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <DeterminismSection />
    </I18nextProvider>
  );

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const count = (html: string, needle: string) => html.split(needle).length - 1;

describe('DeterminismSection at rest', () => {
  it('names the three renders, each with its still loaded lazily and no eager poster', () => {
    const html = render();

    for (const { video, poster } of DETERMINISM_RUNS) {
      expect(html).toContain(`src="${video}"`);
      expect(html).toContain(`src="${poster}"`);
    }
    expect(html).not.toContain('poster=');
    expect(count(html, 'loading="lazy"')).toBe(7);
  });

  it('shows no fingerprint: the runs show their inputs, and the repeat is stated in words', () => {
    const text = render().replace(/<[^>]+>/g, ' ');

    for (const { digest } of DETERMINISM_RUNS) expect(text).not.toContain(digest);
    expect(text).toContain(escape(home.determinism.proof.again));
    for (const name of ['Mai Tran', 'Sam Rivera']) expect(text).toContain(name);
    expect(text).toContain('Health Minute');
    expect(text).toContain(home.determinism.proof.changed.replace('{{field}}', 'accent'));
  });

  it('ships the scroll hint beside the sound control, hidden from assistive tech (the timeline is their way)', () => {
    const html = render();
    const hint = html.slice(html.indexOf('class="det-hint"') - 40, html.indexOf('class="det-again"'));

    expect(home.determinism.proof.scrollHint).toBe('Scroll to play');
    expect(hint).toContain('aria-hidden="true"');
    expect(hint).toContain(home.determinism.proof.scrollHint);
  });

  it('carries all twelve captions as one ordered list, in order', () => {
    const html = render();
    const list = html.slice(html.indexOf('<ol aria-label="What happens'), html.indexOf('</ol>') + 5);
    const captions = Object.values(home.determinism.steps);

    expect(captions).toHaveLength(12);
    expect(list.match(/<li\b/g)).toHaveLength(12);
    const positions = captions.map((caption) => list.indexOf(escape(caption)));

    expect(positions.every((at) => at > -1)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('prints the whole template, its slots filled with run 1’s values', () => {
    const html = render();

    expect(html).toContain('{{ clip }}');
    expect(html).toContain('&quot;media&quot;');
    expect(html).toContain('&quot;watermark&quot;');
    expect(html).toContain('&quot;ducking&quot;');
    expect(html).toContain('doctor-office-clinic.mp4');
    expect(html).toContain('Doctor, Health Minute');
    expect(html).toContain('#FF8AAE');
  });

  it('answers a press from both sides: the parts of the file, the picture, the lower third, the runs, the chapters', () => {
    const html = render();

    for (const beat of ['intro', 'transition', 'clip', 'logo', 'music', 'outro'] as const) {
      const label = home.determinism.proof.showBeat.replace('{{beat}}', home.determinism.beats[beat]);

      expect(html, beat).toContain(`aria-label="${escape(label)}"`);
    }
    expect(count(html, `aria-label="${home.determinism.proof.showPicture}"`)).toBe(1);
    expect(count(html, `aria-label="${home.determinism.proof.showLowerThird}"`)).toBe(1);
    for (const label of Object.values(home.determinism.chapters)) {
      expect(html).toContain(`aria-label="${escape(label)}"`);
    }
    expect(html).toContain(home.determinism.proof.playSound);
  });

  it('stands finished: not pinned, run 1 bracketed and tagged', () => {
    const html = render();

    expect(html).toContain('data-rest=""');
    expect(html).not.toContain('data-pinned');
    expect(count(html, 'class="det-mark"')).toBe(3);
  });

  it('keeps the pipeline out: no lane, no rerun card, no command', () => {
    const html = render();

    expect(html).not.toContain('det-lane');
    expect(html).not.toContain('Run 2 again');
    expect(html).not.toContain('--rerender');
  });
});

// @vitest-environment node
// The Basics panel's format and export-resolution pickers, rendered in en so the new copy keys are guarded
// (t() keys are not type-checked): the seven formats, the chosen one checked, 720p and 1080p but never 4K.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import admin from '@/i18n/locales/en/admin.json';
import { FORMAT_CHOICES, toEditorState } from '../templateEditorModel';
import { BasicsPanel } from './basics-panel';
import { customFrame, FRAME_FIT_CLASS } from './frame-fit';
import { formatLabel } from './safe-guides';

beforeAll(async () => {
  await i18n.init({ lng: 'en', fallbackLng: 'en', ns: ['admin'], defaultNS: 'admin', resources: { en: { admin } } });
});

const noop = () => {};
const state = toEditorState(null);

const render = (next = state) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <BasicsPanel state={next} patch={noop} />
    </I18nextProvider>
  );

const checked = (html: string): string[] =>
  [...html.matchAll(/role="radio" aria-checked="true"[^>]*>(.*?)<\/button>/g)].map((m) =>
    m[1].replace(/<[^>]+>/g, ' ')
  );

describe('BasicsPanel format picker', () => {
  it('offers the seven formats with their ratios', () => {
    const html = render();

    for (const ratio of ['16:9', '9:16', '1:1', '4:5', '4:3', '21:9', '2:3']) expect(html).toContain(ratio);
    for (const name of ['Feed', 'Classic', 'Cinema', 'Tall']) expect(html).toContain(name);
  });

  it('ties the format hint to the radio group', () => {
    const html = render({ ...state, orientation: 'portrait', format: 'feed' });
    const described = /aria-describedby="([^"]+)"/.exec(html)?.[1];

    expect(described).toBeTruthy();
    expect(html).toContain(`id="${described}"`);
  });

  it('checks the chosen format and explains the added ones', () => {
    const html = render({ ...state, orientation: 'portrait', format: 'feed' });

    expect(checked(html)[0]).toContain('Feed');
    expect(html).toContain('Instagram and Facebook feed posts');
  });

  it('flags a custom aspect it carries instead of checking a format', () => {
    const html = render({ ...state, aspect: '5:4' });

    expect(html).toContain('Custom ratio 5:4');
    expect(html).not.toMatch(/aria-checked="true"[^>]*>(?:(?!<\/button>).)*16:9/);
  });

  it('never leaks an untranslated key', () => {
    expect(render()).not.toContain('editor.basics');
  });
});

describe('BasicsPanel resolution picker', () => {
  it('offers 720p and 1080p only: the browser refuses 4K', () => {
    const html = render();

    expect(html).toContain('Export resolution');
    expect(html).toContain('720p');
    expect(html).toContain('1080p');
    expect(html).not.toMatch(/4k/i);
  });

  it('checks the saved resolution, else the engine default for the format', () => {
    expect(checked(render({ ...state, resolution: '1080p' }))).toContain('1080p');
    expect(checked(render())).toContain('720p');
  });
});

describe('format-driven monitor frame', () => {
  it('sizes a frame and labels it for every format', () => {
    for (const format of FORMAT_CHOICES) {
      expect(FRAME_FIT_CLASS[format]).toContain('aspect-');
      expect(formatLabel(format, '30 fps')).toMatch(/^\d+:\d+ · 30 fps$/);
    }
  });

  it('draws feed 4:5 and cinema 21:9', () => {
    expect(FRAME_FIT_CLASS.feed).toContain('4/5');
    expect(FRAME_FIT_CLASS.cinema).toContain('21/9');
  });
});

describe('custom aspect monitor', () => {
  it('draws the real reduced ratio and labels it as such', () => {
    const frame = customFrame('6:2');

    expect(frame?.label).toBe('3:1');
    expect(frame?.style.aspectRatio).toBe('3 / 1');
    expect(formatLabel('3:1', '30 fps')).toBe('3:1 · 30 fps');
  });

  it('ignores a missing or malformed aspect', () => {
    expect(customFrame(undefined)).toBeUndefined();
    expect(customFrame('9:1')).toBeUndefined();
  });
});

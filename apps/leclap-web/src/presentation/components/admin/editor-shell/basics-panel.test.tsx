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
import { CustomAspectFieldsView } from './custom-aspect-field';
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

  it('offers a Custom choice and reveals no fields until it is picked', () => {
    const html = render();

    expect(html).toContain('Custom');
    expect(html).not.toContain('Two whole numbers');
    expect(html).not.toContain('name="aspect-width"');
  });

  it('checks Custom, not a format, for a saved aspect, with its W and H in the fields', () => {
    const html = render({ ...state, aspect: '5:4' });

    expect(checked(html)).toHaveLength(2);
    expect(checked(html)[0]).toContain('Custom');
    expect(html).toMatch(/name="aspect-width"[^>]*value="5"/);
    expect(html).toMatch(/name="aspect-height"[^>]*value="4"/);
    expect(html).toContain('Two whole numbers, from 1:4 to 4:1.');
  });
  it('tells an imported template its content is laid out again by a new ratio', () => {
    const html = render({ ...state, aspect: '3:1', authoredBase: 'landscape' });

    expect(html).toContain('Written for the Landscape frame.');
    expect(render({ ...state, aspect: '3:1' })).not.toContain('Written for');
    expect(html).not.toContain('editor.basics');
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

describe('custom aspect fields', () => {
  const view = (error?: 'aspect_invalid' | 'aspect_out_of_range') =>
    renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <CustomAspectFieldsView width="9" height="1" error={error} onWidth={noop} onHeight={noop} />
      </I18nextProvider>
    );

  it('shows the engine out-of-range rule inline, tied to both fields', () => {
    const html = view('aspect_out_of_range');

    expect(html).toContain('The ratio must stay between 1:4 and 4:1.');
    expect(html).toContain('role="alert"');
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(html).toMatch(/aria-describedby="([^"]+)"/);
  });

  it('shows the engine invalid rule with its limit from the engine constants', () => {
    expect(view('aspect_invalid')).toContain('Use whole numbers from 1 to 1000.');
  });

  it('is quiet when the numbers are fine', () => {
    const html = view();

    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('editor.basics');
  });
});

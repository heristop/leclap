// @vitest-environment node
// The scene strip marks a clip a toggle can leave out: "Optional" until the viewer turns its part off,
// then "Left out". A required clip carries no such badge.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import builder from '@/i18n/locales/en/builder.json';
import { APP_TEMPLATES_BY_ID } from '@leclap/creative-kit';
import { templateService, type Template } from '@/services/templateService';
import { SceneFilmstrip } from './SceneFilmstrip';
import type { SceneModel } from './sceneStatus';

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    ns: ['builder'],
    defaultNS: 'builder',
    resources: { en: { builder } },
  });
});

const fastCurious = {
  id: 'fast-curious',
  descriptor: APP_TEMPLATES_BY_ID['fast-curious']?.descriptor,
} as unknown as Template;

const clip = new File(['x'], 'clip.mp4');

function render(formData: Record<string, string>, clipsBySection: Record<string, File> = {}): string {
  const model: SceneModel = {
    clipsBySection,
    rushesBySection: {},
    editsBySection: {},
    formData,
    musicChoice: null,
    backgroundChoice: null,
  };

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <SceneFilmstrip
        template={fastCurious}
        sections={templateService.orderedInputSections(fastCurious.descriptor)}
        model={model}
        showMedia={false}
        activeName={null}
        onSelect={() => {}}
      />
    </I18nextProvider>
  );
}

describe('SceneFilmstrip optional clips', () => {
  const allFilmed = { video_1: clip, video_2: clip, video_3: clip };

  it('marks a filmed optional clip scene "Optional"', () => {
    const html = render({}, allFilmed);
    const titles = templateService
      .orderedInputSections(fastCurious.descriptor)
      .filter((section) => section.kind === 'clip');

    expect(titles).toHaveLength(3);
    expect(html.match(/>Optional</g)).toHaveLength(1);
    expect(html).not.toContain('Left out');
  });

  it('marks it "Left out" once its toggle is off', () => {
    const html = render({ round_3: 'off' }, allFilmed);

    expect(html).toContain('>Left out<');
    expect(html).not.toContain('>Optional<');
  });

  it('marks it "Left out" while it is not filmed, as the render takes it', () => {
    const html = render({ round_3: 'on' }, { video_1: clip, video_2: clip });

    expect(html.match(/>Left out</g)).toHaveLength(1);
    expect(html).not.toContain('>Optional<');
  });

  it('names the badge in the scene label', () => {
    expect(render({}, allFilmed)).toMatch(/aria-label="[^"]*, Optional"/);
  });
});

// On a phone the lane must shrink to the screen and scroll, or the later scenes (and their badges) sit off
// screen: each flex box between the footer and the lane gives up its content width (min-width: 0).
describe('SceneFilmstrip on a narrow screen', () => {
  it('lets the strip and its lane shrink below their content and scroll sideways', () => {
    const html = render({});
    const outer = /^<div class="([^"]+)"/.exec(html)?.[1] ?? '';
    const lane = /<div[^>]*role="tablist"[^>]*class="([^"]+)"/.exec(html)?.[1] ?? '';

    expect(outer.split(' ')).toContain('min-w-0');
    expect(lane.split(' ')).toEqual(expect.arrayContaining(['min-w-0', 'overflow-x-auto', 'track-edge-fade']));
  });
});

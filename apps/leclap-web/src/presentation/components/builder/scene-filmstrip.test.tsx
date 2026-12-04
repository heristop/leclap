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

function render(formData: Record<string, string>): string {
  const model: SceneModel = {
    clipsBySection: {},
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
  it('marks the optional clip scene "Optional"', () => {
    const html = render({});
    const titles = templateService
      .orderedInputSections(fastCurious.descriptor)
      .filter((section) => section.kind === 'clip');

    expect(titles).toHaveLength(3);
    expect(html.match(/>Optional</g)).toHaveLength(1);
    expect(html).not.toContain('Left out');
  });

  it('marks it "Left out" once its toggle is off', () => {
    const html = render({ round_3: 'off' });

    expect(html).toContain('>Left out<');
    expect(html).not.toContain('>Optional<');
  });

  it('names the badge in the scene label', () => {
    expect(render({})).toMatch(/aria-label="[^"]*, Optional"/);
  });
});

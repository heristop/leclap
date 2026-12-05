// @vitest-environment node
// The builder form renders one input per field; a field bound to a declared `global.fields` entry gets the
// control of its type (colour picker, number, select, URL). Rendered to static markup (no jsdom here).
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import templates from '@/i18n/locales/en/templates.json';
import admin from '@/i18n/locales/en/admin.json';
import type { Template } from '@/services/templateService';
import { APP_TEMPLATES_BY_ID } from '@leclap/creative-kit';
import { TEMPLATE_INPUTS_SECTION } from '@/services/template-inputs';
import { TemplateForm } from './TemplateForm';

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    ns: ['templates', 'admin'],
    defaultNS: 'templates',
    resources: { en: { templates, admin } },
  });
});

function template(global: Record<string, unknown>): Template {
  return {
    id: 't',
    descriptor: {
      global,
      sections: [
        {
          name: 'f',
          type: 'form',
          options: { fields: [{ name: 'TITLE', maxLength: 20, label: { en: 'Title' } }] },
        },
      ],
    },
  } as unknown as Template;
}

function render(
  t: Template,
  formData: Record<string, string> = {},
  sectionName?: string,
  filmed?: ReadonlySet<string>
): string {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <TemplateForm
        template={t}
        formData={formData}
        onFormDataChange={() => {}}
        sectionName={sectionName}
        filmed={filmed}
      />
    </I18nextProvider>
  );
}

const typed = template({
  fields: {
    TITLE: { type: 'text', required: true },
    ACCENT: { type: 'color', default: '#ff5a36', label: { en: 'Accent colour' } },
    HOLD: { type: 'number', default: 3, min: 1, max: 8, label: { en: 'Hold' } },
    MOOD: { type: 'enum', options: ['calm', 'loud'], default: 'calm', label: { en: 'Mood' } },
    LINK: { type: 'url', label: { en: 'Link' } },
  },
});

describe('TemplateForm with declared fields', () => {
  it('renders the form field and every declared field with a control of its type', () => {
    const html = render(typed);

    expect(html).toContain('Title');
    expect(html).toContain('Accent colour');
    expect(html).toContain('type="number"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain('type="url"');
  });

  it('shows a list default as readable text, never [object Object]', () => {
    const html = render(
      template({
        fields: {
          TITLE: { type: 'text', required: true },
          TAGS: { type: 'list', items: { type: 'text' }, default: ['fast', 'local'], label: { en: 'Tags' } },
        },
      })
    );

    expect(html).toContain('placeholder="fast, local"');
    expect(html).not.toContain('[object Object]');
  });

  it('keeps a scene step to its own section', () => {
    const html = render(typed, {}, 'f');

    expect(html).toContain('Title');
    expect(html).not.toContain('Accent colour');
  });

  it('reports a value that does not fit its type', () => {
    const html = render(typed, { HOLD: '12' });

    expect(html).toContain('above the maximum 8');
  });

  it('renders a template without declared fields as plain text inputs', () => {
    const html = render(template({}));

    expect(html).toContain('type="text"');
    expect(html).not.toContain('type="number"');
  });
});

function formTemplate(fields: Record<string, unknown>, formFields: unknown[]): Template {
  return {
    id: 't',
    descriptor: { global: { fields }, sections: [{ name: 'f', type: 'form', options: { fields: formFields } }] },
  } as unknown as Template;
}

describe('TemplateForm typed controls', () => {
  it('leaves an empty number without a default empty, not 0', () => {
    const html = render(formTemplate({ N: { type: 'number' } }, [{ name: 'N', label: { en: 'N' } }]));

    expect(html).toContain('type="number"');
    expect(html).toContain('value=""');
    expect(html).not.toContain('value="0"');
  });

  it('does not clamp a number field without min to 0', () => {
    const html = render(formTemplate({ N: { type: 'number' } }, [{ name: 'N', label: { en: 'N' } }]), { N: '-5' });

    expect(html).toContain('value="-5"');
    expect(html).not.toContain('min="0"');
  });

  it('marks an enum select invalid and points it at its error', () => {
    const html = render(
      formTemplate({ MOOD: { type: 'enum', options: ['calm', 'loud'] } }, [{ name: 'MOOD', label: { en: 'Mood' } }]),
      { MOOD: 'angry' }
    );
    const trigger = /<button[^>]*role="combobox"[^>]*>/.exec(html)?.[0] ?? '';

    expect(trigger).toContain('aria-invalid="true"');
    expect(trigger).toContain('aria-describedby=');
  });

  it('shows the character counter under text controls only', () => {
    const html = render(
      formTemplate({ C: { type: 'color', default: '#ff0000' }, T: { type: 'text' } }, [
        { name: 'C', maxLength: 16, label: { en: 'Colour' } },
        { name: 'T', maxLength: 20, label: { en: 'Text' } },
      ])
    );

    expect(html).toContain('0/20');
    expect(html).not.toContain('/16');
  });

  it('turns the counter red relative to maxLength, not at a fixed 10 left', () => {
    const t = formTemplate({}, [{ name: 'code', maxLength: 6, label: { en: 'Code' } }]);

    expect(render(t, { code: 'ab' })).not.toContain('tabular-nums text-[var(--color-error)]');
    expect(render(t, { code: 'abcdef' })).toContain('tabular-nums text-[var(--color-error)]');
  });

  it('gives each control type its own icon', () => {
    const html = render(typed);
    const icons = new Set([...html.matchAll(/lc-icon-([a-z-]+)/g)].map((match) => match[1]));

    expect(icons.size).toBeGreaterThanOrEqual(5);
  });
});

// The switch a label points at, from static markup: the <label for> whose text is the name, then the control.
function switchNamed(html: string, name: string): string {
  const labels = [...html.matchAll(/<label[^>]*for="([^"]+)"[^>]*>(.*?)<\/label>/g)];
  const id = labels.find((match) => match[2].replace(/<[^>]+>/g, '').includes(name))?.[1];

  if (id === undefined) return '';

  return new RegExp(`<button[^>]*id="${id}"[^>]*>`).exec(html)?.[0] ?? '';
}

describe('TemplateForm on/off toggles', () => {
  const fastCurious = {
    id: 'fast-curious',
    descriptor: APP_TEMPLATES_BY_ID['fast-curious']?.descriptor,
  } as unknown as Template;

  it('renders the end card toggle as a switch, on by default, labelled by the template', () => {
    const html = render(fastCurious, {}, TEMPLATE_INPUTS_SECTION);
    const control = switchNamed(html, 'Include the end card');

    expect(control).toContain('role="switch"');
    expect(control).toContain('aria-checked="true"');
    expect(html).toContain('Included');
  });

  it('shows a toggle answered off as off, "Left out"', () => {
    const html = render(fastCurious, { end_card: 'off' }, TEMPLATE_INPUTS_SECTION);

    expect(switchNamed(html, 'Include the end card')).toContain('aria-checked="false"');
    expect(html).toContain('Left out');
  });

  it('gives a switch no required mark and no character counter', () => {
    const html = render(fastCurious, {}, TEMPLATE_INPUTS_SECTION);

    expect(html).not.toContain('aria-label="required"');
    expect(html).not.toMatch(/>\d+\/\d+</);
    expect(html).not.toContain('role="combobox"');
  });

  describe('when an optional clip is not filmed', () => {
    const twoFilmed = new Set(['video_1', 'video_2']);

    it('shows its toggle as the render takes it: off, "Left out", and why', () => {
      const html = render(fastCurious, {}, TEMPLATE_INPUTS_SECTION, twoFilmed);

      expect(switchNamed(html, 'Include round 3')).toContain('aria-checked="false"');
      expect(html).toContain('Left out');
      expect(html).toContain('Film its clip to include it');
    });

    it('keeps it off when the viewer turned it on', () => {
      const html = render(fastCurious, { round_3: 'on' }, TEMPLATE_INPUTS_SECTION, twoFilmed);

      expect(switchNamed(html, 'Include round 3')).toContain('aria-checked="false"');
      expect(html).toContain('Film its clip to include it');
    });

    it('lets it go once the clip is filmed', () => {
      const html = render(fastCurious, {}, TEMPLATE_INPUTS_SECTION, new Set(['video_1', 'video_2', 'video_3']));

      expect(switchNamed(html, 'Include round 3')).toContain('aria-checked="true"');
      expect(html).not.toContain('Film its clip to include it');
    });

    it('disables the forced switch, and only that one', () => {
      const html = render(fastCurious, {}, TEMPLATE_INPUTS_SECTION, twoFilmed);

      expect(switchNamed(html, 'Include round 3')).toContain('data-disabled');
      expect(switchNamed(html, 'Include round 3')).toMatch(/ disabled=""/);
      expect(switchNamed(html, 'Include the end card')).not.toContain('data-disabled');
      expect(switchNamed(html, 'Include the end card')).not.toMatch(/ disabled=""/);

      const describedBy = /aria-describedby="([^"]+)"/.exec(switchNamed(html, 'Include round 3'))?.[1] ?? '';
      const description = new RegExp(`<p[^>]*id="${describedBy}"[^>]*>(.*?)</p>`).exec(html)?.[1] ?? '';

      expect(description).toContain('Left out');
      expect(description).toContain('Film its clip to include it');
    });

    it('leaves the toggles that gate no clip alone', () => {
      const html = render(fastCurious, {}, TEMPLATE_INPUTS_SECTION, twoFilmed);

      expect(switchNamed(html, 'Include the end card')).toContain('aria-checked="true"');
    });
  });
});

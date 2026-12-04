import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { listSamples, getSample, sampleSupported, SAMPLE_CATEGORIES } from '../src/samples';
import * as samples from '../src/samples';
import { TemplateValidator } from '../src/services/TemplateValidator';
import { sampleRequirements } from '../scripts/sample-metadata';
import type { TemplateDescriptor } from '../src/schemas/template.schemas';

const root = new URL('../../../', import.meta.url);
const readJson = async (relative: string) => JSON.parse(await readFile(new URL(relative, root), 'utf8'));

describe('packaged sample catalog', () => {
  it('matches every canonical entry and preserves its authored descriptor', async () => {
    const catalog = await readJson('examples/showcase/catalog.json');
    const packaged = await readJson('packages/ffmpeg-video-composer/scripts/packaged-templates.json');
    const ids = (list: Array<{ id: string }>) => list.map(({ id }) => id);

    expect(ids(listSamples())).toEqual([...ids(catalog.samples), ...ids(packaged.templates)]);
    expect(listSamples()).toHaveLength(catalog.samples.length + packaged.templates.length);
    for (const sample of catalog.samples) {
      const detail = getSample(sample.id);
      const authored = await readJson(sample.source);
      expect(detail).toMatchObject(sample);
      if (sample.section) {
        expect(detail.template.sections).toEqual(
          authored.sections.filter((s: { name: string }) => s.name === sample.section)
        );
        expect(detail.template.global?.transition).toEqual({ type: 'cut' });
      }
      if (!sample.section) {
        expect(detail.template.sections).toEqual(authored.sections);
        expect(detail.template.global).toEqual(authored.global);
      }
      expect(detail.template.meta).toEqual(authored.meta);
      expect(detail.creativeDirection).toEqual(authored.meta?.creativeDirection);
      for (const partial of detail.template.partials ?? []) {
        const inline = authored.partials?.find((p: { id: string }) => p.id === partial.id);
        expect(partial).toEqual(
          inline ?? {
            id: partial.id,
            ...(await readJson(`packages/leclap-creative-kit/src/partials/${partial.id}.json`)),
          }
        );
      }
      expect(new TemplateValidator().validateTemplate(detail.template).success, sample.id).toBe(true);
      expect(detail.showcasePath).toBe(`/showcase?sample=${sample.id}`);
      expect(detail.preview?.video).toBe(`/videos/showcase/${sample.id}.mp4`);
      expect(listSamples().find(({ id }) => id === sample.id)).not.toHaveProperty('template');
    }
  });

  it('packages the evidence templates whole, outside the showcase: no preview, no showcase page', async () => {
    const catalog = await readJson('examples/showcase/catalog.json');

    for (const id of ['evidence', 'evidence-dark', 'evidence-house']) {
      const { template, orientation, ...summary } = getSample(id);

      expect(catalog.samples.map((sample: { id: string }) => sample.id)).not.toContain(id);
      expect(summary).not.toHaveProperty('preview');
      expect(summary).not.toHaveProperty('showcasePath');
      expect(new TemplateValidator().validateTemplate(template).success, id).toBe(true);

      expect(orientation).toBe('landscape');
      expect((template.partials ?? []).map((partial) => partial.id).sort()).toEqual([
        'evidence-cards',
        'evidence-comparison',
        'evidence-synthesis',
        'evidence-walkthrough',
        'logo-bumper',
      ]);
    }
  });

  it('describes what an evidence render needs: a content file of the declared fields, nothing the engine fills', () => {
    for (const id of ['evidence', 'evidence-dark', 'evidence-house']) {
      const { requirements } = getSample(id);

      expect(
        requirements.variables.map(({ name }) => name),
        id
      ).toEqual([]);
      expect(
        requirements.assets.filter(({ path }) => path.startsWith('global.scopes.')),
        id
      ).toEqual([]);
      expect(
        requirements.assets.filter(({ kind }) => kind === 'video'),
        id
      ).toEqual([]);
      expect(requirements.setup[0], id).toMatch(/content file .*ticket, summary, viewports/);
      // A redaction is content (viewports[].sides[].redact) and a house knob (evidence.redact.block), never a slot.
      expect(JSON.stringify(requirements), id).not.toMatch(/redact/i);
    }
  });

  it('does not report what a repeat item binds to a partial as a variable or an asset', () => {
    const authored = {
      global: { fields: { rows: { type: 'list', items: { type: 'object', properties: {} } } } },
      partials: [
        {
          id: 'clip',
          variables: { source: 'stand-in.webm', lines: [{ text: 'stand-in' }] },
          sections: [{ name: 'c', type: 'video', options: { videoUrl: '{{ source }}', title: '{{ lines.0.text }}' } }],
        },
      ],
      sections: [
        {
          repeat: { over: 'rows', as: 'row' },
          type: 'partial',
          ref: 'clip',
          variables: { source: '{{ row.capture }}', lines: '{{ row.lines }}' },
        },
      ],
    } as unknown as TemplateDescriptor;
    // What an expansion without values leaves: the partial's defaults, and the placeholders inside them.
    const expanded = {
      global: authored.global,
      sections: [{ name: 'c', type: 'video', options: { videoUrl: 'stand-in.webm', title: '{{ lines.0.text }}' } }],
    } as unknown as TemplateDescriptor;
    const requirements = sampleRequirements(expanded, authored);

    expect(requirements.variables).toEqual([]);
    expect(requirements.assets).toEqual([]);
    expect(sampleRequirements(expanded).assets.map(({ reference }) => reference)).toEqual(['stand-in.webm']);
  });

  it('tells a template with fields and a project_video clip to supply the clip too', () => {
    const requirements = sampleRequirements({
      global: { fields: { ticket: { type: 'text', default: 'SHOP-123', maxLength: 32 } } },
      sections: [{ name: 'sidebyside', type: 'project_video' }],
    } as unknown as TemplateDescriptor);

    expect(requirements.projectVideos.map(({ name }) => name)).toContain('sidebyside');
    expect(requirements.setup.join(' ')).toMatch(/project_video clips by section name \(userVideoPaths.*sidebyside/);
  });

  it('keeps the form-field step and calls toggle fields optional once a template declares toggles', () => {
    const toggle = { type: 'enum', options: ['on', 'off'], default: 'on', label: { en: 'Include the end card' } };
    const requirements = sampleRequirements({
      // A declared field a form also asks for (square-promo's optional subtitle) is the form step's, not a field to supply.
      global: { fields: { end_card: toggle, form_1_headline: { type: 'text', required: false } } },
      sections: [
        { name: 'form_1', type: 'form', options: { fields: [{ name: 'form_1_headline', label: { en: 'Headline' } }] } },
        { name: 'intro', type: 'color_background', options: { duration: 1 }, title: '{{ form_1_headline }}' },
        { name: 'video_1', type: 'project_video' },
        { name: 'outro', type: 'color_background', $when: 'end_card=on', options: { duration: 1 } },
      ],
    } as unknown as TemplateDescriptor);
    const setup = requirements.setup.join(' ');

    expect(setup).toMatch(/form fields \(fields\)/);
    expect(setup).toMatch(/optional.*on by default.*end_card/i);
    expect(setup).not.toMatch(/Supply the declared fields/);
    expect(setup).toMatch(/project_video clips by section name \(userVideoPaths.*video_1/);
  });

  it('asks for the declared fields that are not toggles, and only them', () => {
    const toggle = { type: 'enum', options: ['on', 'off'], default: 'on' };
    const requirements = sampleRequirements({
      global: { fields: { ticket: { type: 'text', default: 'SHOP-1' }, end_card: toggle } },
      sections: [{ name: 'intro', type: 'color_background', options: { duration: 1 }, title: '{{ ticket }}' }],
    } as unknown as TemplateDescriptor);

    expect(requirements.setup[0]).toMatch(/fields: ticket\./);
    expect(requirements.setup.join(' ')).not.toMatch(/form fields \(fields\)/);
    expect(requirements.setup.join(' ')).toMatch(/optional.*end_card/i);
  });

  it('reads a toggle as an on/off enum with an on or off default, the options in any order', () => {
    const steps = (end_card: Record<string, unknown>) =>
      sampleRequirements({
        global: { fields: { end_card } },
        sections: [{ name: 'outro', type: 'color_background', $when: 'end_card=on', options: { duration: 1 } }],
      } as unknown as TemplateDescriptor).setup.join(' ');

    expect(steps({ type: 'enum', options: ['off', 'on'], default: 'on' })).toMatch(
      /optional.*on by default.*end_card/i
    );
    expect(steps({ type: 'enum', options: ['on', 'off'], default: 'off' })).toMatch(
      /optional.*off by default.*end_card/i
    );
    expect(steps({ type: 'enum', options: ['on', 'off'] })).toMatch(/Supply the declared fields.*end_card/);
    expect(steps({ type: 'enum', options: ['on', 'off'] })).not.toMatch(/optional/i);
  });

  it('filters categories and case-insensitive search together', async () => {
    expect(SAMPLE_CATEGORIES).toContain('evidence');
    const catalog = await readJson('examples/showcase/catalog.json');
    expect(listSamples({ category: 'evidence' }).map(({ id }) => id)).toEqual([
      'pr-evidence',
      'before-after',
      'evidence',
      'evidence-dark',
      'evidence-house',
    ]);
    expect(listSamples({ category: 'typography' }).map(({ id }) => id)).toEqual([
      'type-impact',
      'editorial-masked-rise',
      'editorial-word-stagger',
      'editorial-highlight',
      'editorial-blur-rise',
      'editorial-split-slide',
      'editorial-elastic-stagger',
      'native-timing',
      'kinetic-type',
      'spring-kinetics',
      'camera-and-graphics',
    ]);
    const effectIds = catalog.samples
      .filter(({ category }: { category: string }) => category === 'effects')
      .map(({ id }: { id: string }) => id);
    expect(listSamples({ category: 'effects' }).map(({ id }) => id)).toEqual(effectIds);
    expect(effectIds).toEqual(expect.arrayContaining(['effects-tour', 'fx-pack', 'word-captions', 'masks']));
    expect(listSamples({ query: 'WoRd StAgGeR' }).map(({ id }) => id)).toEqual(['editorial-word-stagger']);
    expect(listSamples({ category: 'evidence', query: 'BEFORE' }).map(({ id }) => id)).toEqual([
      'before-after',
      'evidence',
      'evidence-dark',
      'evidence-house',
    ]);
    expect(listSamples({ query: 'no matching phrase' })).toEqual([]);
  });

  it('rejects invalid filters and unknown or prototype property IDs', () => {
    for (const id of ['missing', '__proto__', 'constructor', 'toString']) {
      expect(() => getSample(id)).toThrow(/Unknown sample/);
    }
    expect(() => listSamples({ category: 'bad' as never })).toThrow(/category/);
    expect(() => listSamples({ query: 123 as never })).toThrow(/query/);
  });

  it('returns independent nested descriptor and metadata copies', () => {
    const before = getSample('web-app-promo');
    const changed = getSample('web-app-promo');
    changed.template.sections = [];
    changed.requirements.formFields[0].label.en = 'changed';
    changed.preview = { video: 'changed', poster: 'changed', template: 'changed' };
    const listing = listSamples();
    listing[0].requirements.setup.push('changed');
    expect(getSample('web-app-promo')).toEqual(before);
    expect(listSamples()[0].requirements.setup).not.toContain('changed');
  });

  it('discloses actual clips, capture hints, fields, defaults and referenced assets', () => {
    const app = getSample('web-app-promo');
    expect(app.requirements.projectVideos).toEqual([
      expect.objectContaining({
        name: 'video_1',
        duration: 6.4,
        captureMode: 'screen',
        allowedCaptureModes: ['screen', 'upload'],
      }),
    ]);
    expect(app.requirements.formFields.map(({ name }) => name)).toEqual([
      'form_1_app',
      'form_1_promise',
      'form_1_feature',
      'form_1_cta',
    ]);
    expect(app.requirements.variables).toContainEqual(
      expect.objectContaining({ name: 'form_1_app', placeholders: ['{{ form_1_app }}'] })
    );
    expect(app.requirements.assets).toContainEqual(
      expect.objectContaining({ reference: 'lofi-study.mp3', kind: 'music' })
    );
    expect(getSample('before-after').requirements.variables).toContainEqual(
      expect.objectContaining({ name: 'change', default: 'Describe the change', placeholders: ['{{ change }}'] })
    );
    // Its glow is a procedural fx now: the bumper clip of its partial is the asset it references.
    expect(getSample('present-yourself').requirements.assets).toContainEqual(
      expect.objectContaining({ kind: 'video', path: 'sections[3].options.videoUrl' })
    );
    expect(getSample('present-yourself').requirements.assets).not.toContainEqual(
      expect.objectContaining({ reference: '/assets/animations/glow_border.apng' })
    );
    expect(getSample('drink-and-code').requirements.assets).toContainEqual(
      expect.objectContaining({ reference: '{{ videoOutro }}', default: 'videos/outro.mp4' })
    );
  });

  it('keeps the deprecated backend notion as native only and no sample source lives under the removed example', async () => {
    const catalog = await readJson('examples/showcase/catalog.json');
    const legacy = { backend: 'native' } as const;

    expect(Reflect.get(samples, 'SAMPLE_BACKENDS')).toEqual(['native']);
    for (const sample of listSamples()) expect({ ...sample }['backend' as keyof typeof sample]).toBe('native');
    expect({ ...getSample('web-app-promo') }['backend' as 'id']).toBe('native');
    // The deprecated filter is accepted and ignored.
    expect(listSamples(legacy)).toEqual(listSamples());
    expect(listSamples({ category: 'evidence', ...legacy })).toEqual(listSamples({ category: 'evidence' }));
    expect(catalog.samples.filter(({ source }: { source: string }) => source.includes('llm-remotion-title'))).toEqual(
      []
    );
  });

  it('names a registered effect and its host setup without resolving it', () => {
    const requirements = sampleRequirements({
      global: {},
      sections: [{ name: 'promo', type: 'effect', effect: { id: 'studio.promo', version: '1.0.0' } }],
    } as unknown as TemplateDescriptor);

    expect(requirements.effects).toEqual([
      { id: 'studio.promo', version: '1.0.0', sections: ['promo'], customCatalog: true },
    ]);
    expect(requirements.setup.join(' ')).toMatch(/EffectRenderer/);
    expect(requirements.setup.join(' ')).not.toMatch(/remotion/i);
  });

  it('discloses effective title card and lower third fonts', () => {
    const presetFonts = getSample('present-yourself').requirements.assets.filter((asset) => asset.source === 'preset');
    expect([...new Set(presetFonts.map(({ reference }) => reference))].sort()).toEqual(['Anton.ttf', 'Oswald.ttf']);
    expect(presetFonts.some(({ path }) => path.includes('.titleCard.'))).toBe(true);

    const lowerThirdFonts = getSample('footage-edit').requirements.assets.filter(
      (asset) => asset.source === 'preset' && asset.path.includes('.lowerThird.')
    );
    expect(lowerThirdFonts.length).toBeGreaterThan(0);
  });

  it('uses real preset defaults and overrides while preserving descriptors and placeholders', () => {
    const template: TemplateDescriptor = {
      global: { overlays: [{ text: { en: '{{ brand }}' } }, { text: { en: 'Override' }, font: 'archivo-black' }] },
      sections: [
        {
          name: 'card',
          type: 'color_background',
          titleCard: {
            kicker: { en: '{{ project }}' },
            headline: { en: '{{ headline }}' },
            subtitle: { en: ' ' },
            kickerStyle: { font: 'playfair' },
            headlineStyle: { font: { family: 'Inter', weight: 700, style: 'italic' } },
            subtitleStyle: { font: 'pacifico' },
          },
        },
        { name: 'default-caption', type: 'project_video', caption: { text: { en: '{{ caption }}' } } },
        { name: 'subtle-caption', type: 'project_video', caption: { text: { en: 'Subtle' }, style: 'subtle' } },
        {
          name: 'override-caption',
          type: 'project_video',
          caption: { text: { en: 'Override' }, style: 'subtle', font: 'bebas' },
        },
        { name: 'empty-caption', type: 'project_video', caption: { text: { en: ' ' }, font: 'lobster' } },
        {
          name: 'default-lower-third',
          type: 'project_video',
          lowerThird: { title: { en: '{{ title }}' }, subtitle: { en: 'Subtitle' }, badge: { en: 'Badge' } },
        },
      ],
    };
    const original = structuredClone(template);
    const requirements = sampleRequirements(template);
    const presetFonts = requirements.assets.filter((asset) => asset.source === 'preset');
    expect([...new Set(presetFonts.map(({ reference }) => reference))].sort()).toEqual([
      'Anton.ttf',
      'ArchivoBlack.ttf',
      'BebasNeue.ttf',
      'Oswald.ttf',
      'PlayfairDisplay.ttf',
      'Rubik.ttf',
      'google-inter-700-italic.ttf',
    ]);
    expect(presetFonts.find(({ reference }) => reference === 'google-inter-700-italic.ttf')?.font).toEqual({
      family: 'Inter',
      weight: 700,
      style: 'italic',
    });
    expect(requirements.variables).toContainEqual(
      expect.objectContaining({ name: 'headline', placeholders: ['{{ headline }}'] })
    );
    expect(requirements.variables).toContainEqual(
      expect.objectContaining({ name: 'brand', placeholders: ['{{ brand }}'] })
    );
    expect(template).toEqual(original);
  });

  it('classifies an exact-placeholder image default without rewriting the authored watermark', () => {
    expect(
      getSample('drink-and-code').requirements.assets.find(({ reference }) => reference === '{{ watermark }}')
    ).toMatchObject({
      kind: 'image',
      reference: '{{ watermark }}',
      default: 'pictures/logo.png',
    });
  });

  it('lists effective font files without treating preset font IDs as external assets', () => {
    const requirements = sampleRequirements({
      global: { overlays: [{ text: { en: 'Brand' }, font: 'archivo-black' }] },
      sections: [
        {
          name: 'card',
          type: 'color_background',
          titleCard: { headline: { en: 'Title' }, headlineStyle: { font: 'bebas' } },
          caption: { text: { en: 'Caption' }, font: 'oswald' },
          filters: [{ type: 'drawtext', values: { text: { en: 'Raw text' }, fontfile: 'Custom.ttf' } }],
        },
      ],
    });
    expect(
      requirements.assets
        .filter(({ kind }) => kind === 'font')
        .map(({ reference }) => reference)
        .sort()
    ).toEqual(['ArchivoBlack.ttf', 'BebasNeue.ttf', 'Custom.ttf', 'Oswald.ttf']);
  });

  it('keeps committed generated data fresh against canonical sources', async () => {
    const { spawnSync } = await import('node:child_process');
    const result = spawnSync('pnpm', ['--filter', 'ffmpeg-video-composer', 'generate:samples', '--check'], {
      cwd: fileURLToPath(root),
      encoding: 'utf8',
    });
    expect(result.status, result.stderr + result.stdout).toBe(0);
  });
});

describe('sample resolution', () => {
  it('names the resolution a sample asks for, only when it asks', () => {
    expect(getSample('resolution-4k').resolution).toBe('4k');
    expect(listSamples().find(({ id }) => id === 'resolution-1080p')?.resolution).toBe('1080p');
    expect(getSample('drink-and-code')).not.toHaveProperty('resolution');
  });

  it('keeps a 4k sample off the browser and the device, where 4k is refused', () => {
    const [fourK, hd, plain] = ['resolution-4k', 'resolution-1080p', 'drink-and-code'].map(getSample);

    expect(sampleSupported(fourK, 'node')).toBe(true);
    expect(sampleSupported(fourK, 'browser')).toBe(false);
    expect(sampleSupported(fourK, 'device')).toBe(false);
    expect(sampleSupported(hd, 'browser')).toBe(true);
    expect(sampleSupported(plain, 'device')).toBe(true);
  });
});

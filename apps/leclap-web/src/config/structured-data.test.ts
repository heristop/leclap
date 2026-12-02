import { describe, expect, it } from 'vitest';
import { buildHomeStructuredData, serializeJsonLd, type HomeStructuredDataInput } from './structured-data.ts';

const input: HomeStructuredDataInput = {
  lang: 'fr',
  url: 'https://leclap.dev/fr',
  description: 'Une description localisée.',
  sourceDescription: 'The canonical repository description.',
  faq: [
    { question: 'Qu’est-ce que LeClap ?', answer: 'Un moteur de modèles JSON.' },
    { question: 'Faut-il un serveur ?', answer: 'Non.' },
  ],
};

const find = (type: string) => buildHomeStructuredData(input).find((block) => block['@type'] === type);

describe('buildHomeStructuredData', () => {
  it('emits the five entities, each with a schema.org context', () => {
    const blocks = buildHomeStructuredData(input);

    expect(blocks.map((block) => block['@type'])).toEqual([
      'WebSite',
      'Organization',
      'SoftwareApplication',
      'SoftwareSourceCode',
      'FAQPage',
    ]);

    for (const block of blocks) {
      expect(block['@context']).toBe('https://schema.org');
    }
  });

  it('localises the website to the route', () => {
    expect(find('WebSite')).toMatchObject({ url: 'https://leclap.dev/fr', inLanguage: 'fr', name: 'LeClap' });
    expect(find('FAQPage')).toMatchObject({ inLanguage: 'fr' });
  });

  it('ties the organization to the repository and the three npm packages', () => {
    expect(find('Organization')?.sameAs).toEqual([
      'https://github.com/heristop/leclap',
      'https://www.npmjs.com/package/ffmpeg-video-composer',
      'https://www.npmjs.com/package/@leclap/cli',
      'https://www.npmjs.com/package/@leclap/mcp',
    ]);
  });

  it('describes a developer application on its four runtimes under MIT', () => {
    expect(find('SoftwareApplication')).toMatchObject({
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Node.js, Web, iOS, Android',
      license: 'https://opensource.org/licenses/MIT',
      codeRepository: 'https://github.com/heristop/leclap',
      description: 'Une description localisée.',
    });
  });

  it('keeps the source block on the canonical description and links it to the application', () => {
    const app = find('SoftwareApplication');
    const source = find('SoftwareSourceCode');

    expect(source?.description).toBe('The canonical repository description.');
    expect(source?.codeRepository).toBe('https://github.com/heristop/leclap');
    expect(source?.targetProduct).toEqual({ '@id': app?.['@id'] });
  });

  it('turns each question into a Question with an accepted answer, in order', () => {
    const entities = find('FAQPage')?.mainEntity as Array<Record<string, any>>;

    expect(entities.map((entity) => [entity.name, entity.acceptedAnswer.text])).toEqual([
      ['Qu’est-ce que LeClap ?', 'Un moteur de modèles JSON.'],
      ['Faut-il un serveur ?', 'Non.'],
    ]);
    expect(entities.every((entity) => entity['@type'] === 'Question')).toBe(true);
    expect(entities.every((entity) => entity.acceptedAnswer['@type'] === 'Answer')).toBe(true);
  });

  it('invents no ratings, reviews or offers', () => {
    const text = JSON.stringify(buildHomeStructuredData(input));

    expect(text).not.toMatch(/aggregateRating|"review"|"offers"|ratingValue/);
  });

  it('resolves every @id reference to an entity in the same set', () => {
    const blocks = buildHomeStructuredData(input);
    const ids = new Set(blocks.map((block) => block['@id']).filter(Boolean));
    const refs = [...JSON.stringify(blocks).matchAll(/\{"@id":"([^"]+)"\}/g)].map(([, id]) => id);

    expect(refs.length).toBeGreaterThan(0);

    for (const ref of refs) {
      expect(ids.has(ref), ref).toBe(true);
    }
  });
});

describe('serializeJsonLd', () => {
  it('round-trips as JSON', () => {
    const [block] = buildHomeStructuredData(input);

    expect(JSON.parse(serializeJsonLd(block))).toEqual(block);
  });

  it('cannot close the script element early', () => {
    const html = serializeJsonLd({ '@type': 'Thing', name: '</script><script>alert(1)</script> & <b>' });

    expect(html).not.toContain('<');
    expect(JSON.parse(html).name).toBe('</script><script>alert(1)</script> & <b>');
  });
});

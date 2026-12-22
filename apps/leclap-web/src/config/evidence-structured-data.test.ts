import { describe, expect, it } from 'vitest';
import {
  buildEvidenceStructuredData,
  EVIDENCE_FILM,
  type EvidenceStructuredDataInput,
} from './evidence-structured-data.ts';

const input: EvidenceStructuredDataInput = {
  lang: 'fr',
  url: 'https://leclap.dev/fr/evidence',
  homeUrl: 'https://leclap.dev/fr',
  title: 'Vidéos de preuve pour pull requests',
  howTo: {
    name: 'Une vidéo de preuve en quatre étapes',
    description: 'Une vidéo de preuve est un court clip.',
    steps: [
      { name: 'Ajoutez la CLI', text: 'Elle écrit la dépendance.', command: 'npx -y @leclap/cli init --evidence' },
      { name: 'Rendez', text: 'Un rendu écrit la vidéo.', command: 'npx @leclap/cli render evidence' },
    ],
  },
  film: { name: 'Le film', description: 'Cinquante secondes.' },
};

const blocks = buildEvidenceStructuredData(input);
const find = (type: string) => blocks.find((block) => block['@type'] === type);

describe('buildEvidenceStructuredData', () => {
  it('emits a breadcrumb, the how-to and the film, each with a schema.org context', () => {
    expect(blocks.map((block) => block['@type'])).toEqual(['BreadcrumbList', 'HowTo', 'VideoObject']);

    for (const block of blocks) expect(block['@context']).toBe('https://schema.org');
  });

  it('leads the breadcrumb from the localized home to this page', () => {
    expect(find('BreadcrumbList')?.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'LeClap', item: 'https://leclap.dev/fr' },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Vidéos de preuve pour pull requests',
        item: 'https://leclap.dev/fr/evidence',
      },
    ]);
  });

  it('numbers the steps in order, each with its command and its anchor on the page', () => {
    const how = find('HowTo');

    expect(how).toMatchObject({ name: 'Une vidéo de preuve en quatre étapes', inLanguage: 'fr' });
    expect(how?.step).toEqual([
      {
        '@type': 'HowToStep',
        position: 1,
        name: 'Ajoutez la CLI',
        text: 'Elle écrit la dépendance. npx -y @leclap/cli init --evidence',
        url: 'https://leclap.dev/fr/evidence#start-1',
      },
      {
        '@type': 'HowToStep',
        position: 2,
        name: 'Rendez',
        text: 'Un rendu écrit la vidéo. npx @leclap/cli render evidence',
        url: 'https://leclap.dev/fr/evidence#start-2',
      },
    ]);
    expect(how?.tool).toEqual([{ '@type': 'HowToTool', name: '@leclap/cli' }]);
  });

  it('describes the film in the visitor’s cut, with its real length and publication date', () => {
    expect(find('VideoObject')).toMatchObject({
      name: 'Le film',
      description: 'Cinquante secondes.',
      inLanguage: 'fr',
      thumbnailUrl: 'https://leclap.dev/videos/films/leclap-agentic.fr.webp',
      contentUrl: 'https://leclap.dev/videos/films/leclap-agentic.fr.mp4',
      duration: 'PT50S',
      uploadDate: EVIDENCE_FILM.uploadDate,
    });
  });

  it('gives the other languages the English cut', () => {
    const [, , film] = buildEvidenceStructuredData({ ...input, lang: 'de' });

    expect(film.contentUrl).toBe('https://leclap.dev/videos/films/leclap-agentic.en.mp4');
  });
});

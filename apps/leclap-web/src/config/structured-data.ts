// JSON-LD for the home page, built per locale at prerender time (scripts/seo-prerender.ts) so every
// language carries its own URL, `inLanguage`, description and FAQ rather than one static English block
// shared by every route. Plain data in, plain data out: no runtime imports beyond site.ts, because the
// prerender script loads it through Node's type stripping (see the note at the top of site.ts).
//
// Deliberately absent: ratings, reviews and offers. LeClap is a free MIT project with no reviews to
// cite, and structured data that claims either is worse than none.

import { REPO_URL, SITE_URL } from './site.ts';

export type JsonLdBlock = Record<string, unknown> & { '@type': string };

export type FaqEntry = { question: string; answer: string };

export type HomeStructuredDataInput = {
  lang: string;
  /** Absolute URL of this locale's home page. */
  url: string;
  /** The localized one-line pitch (the page's meta description). */
  description: string;
  /** The canonical repository description from .github/repo-metadata.json. */
  sourceDescription: string;
  faq: readonly FaqEntry[];
};

const NPM_PACKAGES = ['ffmpeg-video-composer', '@leclap/cli', '@leclap/mcp'] as const;
const MIT = 'https://opensource.org/licenses/MIT';
const AUTHOR = { '@type': 'Person', name: 'Alexandre Mogère' } as const;

export function buildHomeStructuredData({
  lang,
  url,
  description,
  sourceDescription,
  faq,
}: HomeStructuredDataInput): JsonLdBlock[] {
  const context = 'https://schema.org';
  const ids = {
    website: `${SITE_URL}/#website`,
    organization: `${SITE_URL}/#organization`,
    application: `${SITE_URL}/#application`,
    source: `${SITE_URL}/#source`,
  };

  return [
    {
      '@context': context,
      '@type': 'WebSite',
      '@id': ids.website,
      name: 'LeClap',
      url,
      description,
      inLanguage: lang,
      publisher: { '@id': ids.organization },
    },
    {
      '@context': context,
      '@type': 'Organization',
      '@id': ids.organization,
      name: 'LeClap',
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/apple-touch-icon.png`,
      founder: AUTHOR,
      sameAs: [REPO_URL, ...NPM_PACKAGES.map((name) => `https://www.npmjs.com/package/${name}`)],
    },
    {
      '@context': context,
      '@type': 'SoftwareApplication',
      '@id': ids.application,
      name: 'LeClap',
      url,
      description,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Node.js, Web, iOS, Android',
      license: MIT,
      codeRepository: REPO_URL,
      softwareHelp: `${SITE_URL}/doc`,
      inLanguage: lang,
      author: AUTHOR,
      publisher: { '@id': ids.organization },
    },
    {
      '@context': context,
      '@type': 'SoftwareSourceCode',
      '@id': ids.source,
      name: 'LeClap',
      description: sourceDescription,
      codeRepository: REPO_URL,
      programmingLanguage: ['TypeScript', 'Rust'],
      runtimePlatform: ['Node.js', 'WebAssembly', 'React Native'],
      license: MIT,
      author: AUTHOR,
      targetProduct: { '@id': ids.application },
    },
    {
      '@context': context,
      '@type': 'FAQPage',
      inLanguage: lang,
      mainEntity: faq.map(({ question, answer }) => ({
        '@type': 'Question',
        name: question,
        acceptedAnswer: { '@type': 'Answer', text: answer },
      })),
    },
  ];
}

// `<` is escaped to its JSON form so no string in the data can end the script element early, whatever
// a translator types into the FAQ.
export const serializeJsonLd = (block: JsonLdBlock): string => JSON.stringify(block).replace(/</g, String.raw`\u003c`);

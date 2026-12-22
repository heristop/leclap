// JSON-LD for /evidence, built per locale at prerender time (scripts/seo-prerender.ts) from the same locale strings
// the page shows, so what a crawler parses cannot drift from what a visitor reads: the trail back to the home page,
// the "make your own" steps as a HowTo, and the agentic development film as a VideoObject. Plain data in, plain data
// out, loaded by Node's type stripping like structured-data.ts (see the note at the top of site.ts).

import { filmAsset } from '../presentation/components/home/films.ts';
import { SITE_URL } from './site.ts';
import type { JsonLdBlock } from './structured-data.ts';

/** The film's facts: first published with the commit that added it (46e194cb4), 50 seconds long. */
export const EVIDENCE_FILM = { uploadDate: '2026-09-28T08:26:46+02:00', seconds: 50 } as const;

export type EvidenceStep = { name: string; text: string; command: string };

export type EvidenceStructuredDataInput = {
  lang: string;
  /** Absolute URL of this locale's /evidence page, and of its home page. */
  url: string;
  homeUrl: string;
  /** The page's own name in the breadcrumb (its localized SEO title, without the brand). */
  title: string;
  howTo: { name: string; description: string; steps: readonly EvidenceStep[] };
  film: { name: string; description: string };
};

/** The anchor of step `position` (1-based) in the page's "make your own" section. */
export const evidenceStepAnchor = (position: number): string => `start-${position}`;

export function buildEvidenceStructuredData({
  lang,
  url,
  homeUrl,
  title,
  howTo,
  film,
}: EvidenceStructuredDataInput): JsonLdBlock[] {
  const context = 'https://schema.org';
  const cut = filmAsset('agentic', lang);

  return [
    {
      '@context': context,
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'LeClap', item: homeUrl },
        { '@type': 'ListItem', position: 2, name: title, item: url },
      ],
    },
    {
      '@context': context,
      '@type': 'HowTo',
      name: howTo.name,
      description: howTo.description,
      inLanguage: lang,
      tool: [{ '@type': 'HowToTool', name: '@leclap/cli' }],
      step: howTo.steps.map(({ name, text, command }, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name,
        text: `${text} ${command}`,
        url: `${url}#${evidenceStepAnchor(index + 1)}`,
      })),
    },
    {
      '@context': context,
      '@type': 'VideoObject',
      name: film.name,
      description: film.description,
      inLanguage: lang,
      thumbnailUrl: `${SITE_URL}${cut.poster}`,
      contentUrl: `${SITE_URL}${cut.mp4}`,
      uploadDate: EVIDENCE_FILM.uploadDate,
      duration: `PT${EVIDENCE_FILM.seconds}S`,
    },
  ];
}

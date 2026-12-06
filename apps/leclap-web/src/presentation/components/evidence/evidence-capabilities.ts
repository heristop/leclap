// The cursor and sound capabilities of the evidence video, as the page lists them. The copy lives under
// `evidencePage.capabilities.groups.<group>.items.<id>`; `code` is the one config key worth showing, never translated.
export interface EvidenceCapability {
  id: string;
  /** The config key to show beside the copy, when the reader will want to type it. */
  code?: string;
}

export interface EvidenceCapabilityGroup {
  id: 'cursor' | 'sound' | 'privacy' | 'brand';
  /** Columns of the group's grid from `lg` up: its items, at least two, and three for a group of more than four. */
  columns: 2 | 3 | 4;
  items: readonly EvidenceCapability[];
}

export const EVIDENCE_CAPABILITIES: readonly EvidenceCapabilityGroup[] = [
  {
    id: 'cursor',
    columns: 3,
    items: [
      { id: 'glide' },
      { id: 'click' },
      { id: 'text', code: 'cursor.follow: "page"' },
      { id: 'override' },
      { id: 'image' },
      { id: 'synthesize', code: 'cursor.synthesize' },
    ],
  },
  {
    id: 'sound',
    columns: 2,
    items: [
      { id: 'clickSound', code: 'cursor.click.sound' },
      { id: 'music', code: 'music' },
    ],
  },
  {
    id: 'privacy',
    columns: 2,
    items: [
      { id: 'redact', code: 'sides[].redact' },
      { id: 'selectors', code: 'EVIDENCE_REDACT' },
    ],
  },
  {
    id: 'brand',
    columns: 4,
    items: [
      { id: 'house', code: 'leclap.config.json' },
      { id: 'theme', code: 'leclap brand <url>' },
      { id: 'logoBeat', code: 'cards.logoBeat' },
      { id: 'looks', code: 'evidence-dark' },
    ],
  },
];

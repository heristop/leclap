// The cursor and sound capabilities of the evidence video, as the page lists them. The copy lives under
// `evidencePage.capabilities.groups.<group>.items.<id>`; `code` is the one config key worth showing, never translated.
export interface EvidenceCapability {
  id: string;
  /** The config key to show beside the copy, when the reader will want to type it. */
  code?: string;
}

export interface EvidenceCapabilityGroup {
  id: 'cursor' | 'sound';
  items: readonly EvidenceCapability[];
}

export const EVIDENCE_CAPABILITIES: readonly EvidenceCapabilityGroup[] = [
  {
    id: 'cursor',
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
    items: [
      { id: 'clickSound', code: 'cursor.click.sound' },
      { id: 'music', code: 'music' },
    ],
  },
];

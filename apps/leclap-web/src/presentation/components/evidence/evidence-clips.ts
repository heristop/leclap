// Real review clips from this repo's own pull requests, re-encoded down for the page from their originals in
// .github/pr-media/<slug>/ (960 px wide, crf 26). Each was rendered by LeClap with the house evidence template and
// played inline in its pull request's description. The titles and lines live under `evidence.clips.items.<id>`.
export interface EvidenceClip {
  id: 'glow' | 'builder' | 'flare' | 'settle';
  /** The merged pull request the clip was made for. */
  pr: number;
  /** Where the original lives, under .github/pr-media/. */
  source: string;
  /** Basename under /videos/home/evidence/: an .mp4 and its .webp poster. */
  file: string;
}

export const EVIDENCE_CLIPS: readonly EvidenceClip[] = [
  { id: 'glow', pr: 156, source: 'showcase-mobile-glow/leclap-pr-156-evidence.mp4', file: 'pr-156' },
  { id: 'builder', pr: 139, source: 'builder-polish/leclap-pr-139-evidence.mp4', file: 'pr-139' },
  { id: 'flare', pr: 198, source: 'fx-flare/leclap-182-evidence.mp4', file: 'pr-198' },
  { id: 'settle', pr: 138, source: 'settle-jitter/leclap-pr-138-evidence.mp4', file: 'pr-138' },
];

export const PULL_URL = 'https://github.com/heristop/leclap/pull/';

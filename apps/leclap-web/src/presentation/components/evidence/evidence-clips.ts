// The clips strip: the demo shop's change (SHOP-123 on examples/agentic-pr-video/demo-shop), filmed at twice the size it
// plays at and rendered by LeClap from two configuration files with its packaged `evidence-house` template.
// .github/pr-media/site-video-polish/make-media.sh records, renders and encodes both: 1280 px wide, no audio track (they
// loop muted), each poster a frame that shows the product. The title and line live under
// `evidencePage.clips.items.<id>`.
export interface EvidenceClip {
  id: 'phone' | 'walkthrough';
  /** A comparison plays two captures side by side; a walkthrough explains one with timed steps. */
  kind: 'compare' | 'walkthrough';
  /** Basename under /videos/home/evidence/: an .mp4 and its .webp poster. */
  file: string;
  /** The re-encoded frame, to reserve its box before the poster loads. */
  width: number;
  height: number;
}

export const EVIDENCE_CLIPS: readonly EvidenceClip[] = [
  {
    // 19.3 s, about 690 KB: a desktop viewport then a phone one, the poster on the desktop freeze.
    id: 'phone',
    kind: 'compare',
    file: 'shop-123-desktop-phone',
    width: 1280,
    height: 720,
  },
  {
    // 20.2 s, about 770 KB: `mode: walkthrough` with four timed steps, the camera following the cursor through the new
    // cart. The poster is the first step, up close.
    id: 'walkthrough',
    kind: 'walkthrough',
    file: 'shop-123-walkthrough',
    width: 1280,
    height: 720,
  },
];

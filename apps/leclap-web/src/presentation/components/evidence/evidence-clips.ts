// The clips strip: two renders of the same demo-shop change (SHOP-123 on examples/agentic-pr-video/demo-shop), both
// made by LeClap from a configuration file and its packaged `evidence-house` template on pull request #202
// (branch feat/evidence-from-config). Re-encoded for the page from the originals there, 960 px wide:
//   ffmpeg -i <original> -vf "scale=960:-2:flags=lanczos,format=yuv420p" -c:v libx264 -preset slow -crf 22 \
//     -profile:v high -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
//     -c:a aac -b:a 96k -movflags +faststart <file>.mp4
// and the poster is one frame of the re-encode (`ffmpeg -ss <s> -i <file>.mp4 -frames:v 1 -c:v libwebp
// -quality 80 <file>.webp`): the shipped clip at 6.8 s, its manifest's own poster moment; the preview at 16 s, on
// the phone comparison that is new in it. The titles and lines live under `evidencePage.clips.items.<id>`.
export interface EvidenceClip {
  id: 'shipped' | 'preview';
  /** The pull request the render belongs to; a preview has none, since it is not shipped. */
  pr?: number;
  /** A mockup of the next iteration, labelled as such wherever it shows. */
  preview: boolean;
  /** Where the original lives, on pull request #202's branch. */
  source: string;
  /** Basename under /videos/home/evidence/: an .mp4 and its .webp poster. */
  file: string;
}

export const EVIDENCE_CLIPS: readonly EvidenceClip[] = [
  {
    // 12.33 s, 1280x720, 1,365,465 bytes: the final render, `leclap render evidence-house --content content.json`
    // with the repository's leclap.config.json (the same house look the old Python example drew, by the engine).
    id: 'shipped',
    pr: 202,
    preview: false,
    source: '.github/pr-media/evidence-from-config/leclap/leclap-evidence.mp4',
    file: 'shop-123-evidence',
  },
  {
    // 23 s, 1280x720: the next iteration's target look, desktop then phone, built from the resolved descriptor.
    id: 'preview',
    preview: true,
    source: '.superpowers/evidence-target/target.mp4',
    file: 'shop-123-preview',
  },
];

export const PULL_URL = 'https://github.com/heristop/leclap/pull/';

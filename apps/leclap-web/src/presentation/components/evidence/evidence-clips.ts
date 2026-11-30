// The clips strip: two renders of the same demo-shop change (SHOP-123 on examples/agentic-pr-video/demo-shop), both
// made by LeClap from a configuration file and its packaged `evidence-house` template, each by the pull request that
// shipped the look it shows. Re-encoded for the page from the originals there, 960 px wide:
//   ffmpeg -i <original> -vf "scale=960:-2:flags=lanczos,format=yuv420p" -c:v libx264 -preset slow -crf 22 \
//     -profile:v high -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
//     -c:a aac -b:a 96k -movflags +faststart <file>.mp4
// and the poster is one frame of the re-encode (`ffmpeg -ss <s> -i <file>.mp4 -frames:v 1 -c:v libwebp
// -quality 80 <file>.webp`): #202's clip at 6.8 s, its manifest's own poster moment; #217's at 12.5 s, on the phone
// comparison it adds. The titles and lines live under `evidencePage.clips.items.<id>`.
export interface EvidenceClip {
  id: 'shipped' | 'phone';
  /** The pull request that shipped the render. */
  pr: number;
  /** Where the original lives in the repository. */
  source: string;
  /** Basename under /videos/home/evidence/: an .mp4 and its .webp poster. */
  file: string;
}

export const EVIDENCE_CLIPS: readonly EvidenceClip[] = [
  {
    // 12.33 s, 1280x720, 1,365,465 bytes: `leclap render evidence-house --content content.json` with the repository's
    // leclap.config.json (the same house look the old Python example drew, by the engine).
    id: 'shipped',
    pr: 202,
    source: '.github/pr-media/evidence-from-config/leclap/leclap-evidence.mp4',
    file: 'shop-123-evidence',
  },
  {
    // 17.6 s, 1280x720, 2,072,199 bytes: one `leclap render evidence-house --content … --poster --preview --pr-block
    // github --qc --max-size 10`, a desktop viewport then a phone one (copy in a column beside each phone), the
    // settled intro card as frame 0.
    id: 'phone',
    pr: 217,
    source: '.github/pr-media/evidence-enhancements/leclap-evidence-enhancements-evidence.mp4',
    file: 'shop-123-desktop-phone',
  },
];

export const PULL_URL = 'https://github.com/heristop/leclap/pull/';

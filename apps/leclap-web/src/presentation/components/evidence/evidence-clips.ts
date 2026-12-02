// The clips strip: one render of the demo-shop change (SHOP-123 on examples/agentic-pr-video/demo-shop), made by
// LeClap from a configuration file and its packaged `evidence-house` template: a desktop viewport, then a phone one.
// Re-encoded for the page from the original under .github/pr-media/evidence-enhancements/, 960 px wide:
//   ffmpeg -i <original> -vf "scale=960:-2:flags=lanczos,format=yuv420p" -c:v libx264 -preset slow -crf 22 \
//     -profile:v high -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
//     -c:a aac -b:a 96k -movflags +faststart <file>.mp4
// and the poster is one frame of the re-encode at 12.5 s (`ffmpeg -ss 12.5 -i <file>.mp4 -frames:v 1 -c:v libwebp
// -quality 80 <file>.webp`), on the phone comparison. The title and line live under `evidencePage.clips.items.<id>`.
export interface EvidenceClip {
  id: 'phone';
  /** Basename under /videos/home/evidence/: an .mp4 and its .webp poster. */
  file: string;
}

export const EVIDENCE_CLIPS: readonly EvidenceClip[] = [
  {
    // 17.6 s, 1280x720, 2,072,199 bytes: one `leclap render evidence-house --content ... --poster --preview --pr-block
    // github --qc --max-size 10`, a desktop viewport then a phone one (copy in a column beside each phone), the
    // settled intro card as frame 0.
    id: 'phone',
    file: 'shop-123-desktop-phone',
  },
];

/** A digest cut into groups of `size` characters, so 64 hex characters read as a short, scannable block. */
export const digestGroups = (hex: string, size = 8): string[] =>
  Array.from({ length: Math.ceil(hex.length / size) }, (_, index) => hex.slice(index * size, (index + 1) * size));

/** How much of its box a measured line fills, from 0 to 1. A line that would leave the box reads as full. */
export const widthShare = (px: number, box: number): number => Math.min(1, Math.max(0, px / box));

// Every value here comes from a real file; nothing is made up for the page.
//
// render: the SHOP-123 evidence clip the scroll above plays, rendered from configuration with the packaged
// `evidence-house` template by .github/pr-media/site-video-polish/make-media.sh (scroll.mp4 there, 13.4 s at 30 fps,
// 1280x720, 1,610,646 bytes; the page serves a smaller encode of it).
//   manifestDigest: `output.sha256` in that render's manifest, scroll.mp4.manifest.json.
//   fileDigest:     `shasum -a 256` on the rendered file.
//   frames:         the manifest's `qc` frame_count finding (402 against 13.4 s x 30 fps).
//   captures:       `shasum -a 256` on raw/before.mp4 and raw/after.mp4, the two demo-shop recordings; the
//                   manifest's `assets` lists the same two digests. The page's stills
//                   (public/videos/home/evidence/shop-123-capture-*.webp) are frames of those files at 2.6 s, the
//                   moment the clip freezes on.
//   tokens:         the render path is the engine running FFmpeg on a JSON template; it has no model to call.
//
// copy: examples/agentic-pr-video/evidence-skill/wrap.py measuring the before pane's description on Rubik at
// 20 px against the 592 px pane (template.json: size.desc, geom.pane, limit.descLines), from that folder:
//   python3 -I -c "from wrap import width, wrap_checked; ..." with
//   F=../../../packages/leclap-creative-kit/src/library/fonts/Rubik.ttf
//   shipped: build.py's balanced() break of the SHOP-123 description, each line through width(line, F, 20).
//   draft:   the same description with ", below the shipping and returns notes" added; wrap_checked(..., 592,
//            max_lines=2) raised `Overflow: before desc: 3 lines > 2 allowed, '…'`.
export const TRUST_PROOF = {
  captures: [
    { side: 'before', file: 'before.mp4', digest: 'dfd1dd0c378a1a96970f5f81f23132984b9d449a452ac538cde0f1d030a547b8' },
    { side: 'after', file: 'after.mp4', digest: 'd735788b551f31173155d93c5907264a714be5899c07a03693290c7d2ecacf10' },
  ],
  copy: {
    box: 592,
    maxLines: 2,
    shipped: [
      { text: 'Add to cart is small grey text under the product copy.', px: 482 },
      { text: 'A click only bumps a quiet Cart (1) in the header.', px: 434 },
    ],
    draft: { lines: 3, message: 'before desc: 3 lines > 2 allowed' },
  },
  render: {
    file: 'leclap-evidence.mp4',
    manifestDigest: 'a194205dca8cf541d06b0262ebba4875993e2a5b0d318530b4623f18ed85047a',
    fileDigest: 'a194205dca8cf541d06b0262ebba4875993e2a5b0d318530b4623f18ed85047a',
    frames: 402,
    tokens: 0,
  },
} as const;

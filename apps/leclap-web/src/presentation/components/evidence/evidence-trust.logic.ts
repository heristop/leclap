/** A digest cut into groups of `size` characters, so 64 hex characters read as a short, scannable block. */
export const digestGroups = (hex: string, size = 8): string[] =>
  Array.from({ length: Math.ceil(hex.length / size) }, (_, index) => hex.slice(index * size, (index + 1) * size));

/** How much of its box a measured line fills, from 0 to 1. A line that would leave the box reads as full. */
export const widthShare = (px: number, box: number): number => Math.min(1, Math.max(0, px / box));

// Every value here comes from a real file; nothing is made up for the page.
//
// render: the SHOP-123 evidence clip the clips strip plays, rendered from configuration with the packaged
// `evidence-house` template on pull request #202 (branch feat/evidence-from-config,
// .github/pr-media/evidence-from-config/leclap/leclap-evidence.mp4: 12.3 s at 30 fps, 1280x720, 1,365,465 bytes).
//   manifestDigest: `output.sha256` in that render's manifest, leclap-shop-123-evidence.mp4.manifest.json.
//   fileDigest:     `shasum -a 256 leclap-evidence.mp4` on the delivered file.
//   frames:         the manifest's `qc` frame_count finding (369 against 12.3 s x 30 fps).
//   captures:       `shasum -a 256` on raw/before.mp4 and raw/after.mp4, the two demo-shop recordings; the
//                   manifest's `assets` lists the same two digests. The page's stills
//                   (public/videos/home/evidence/shop-123-capture-*.webp) are frames of those files, taken with
//                   `ffmpeg -ss <trim + freeze.at> -i raw/<side>.mp4 -frames:v 1 -vf scale=480:-2` (before 2.9 s,
//                   after 1.8 s: the moment the clip freezes on).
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
    { side: 'before', file: 'before.mp4', digest: '54927de003439abb2ec4b62918bb2e6fa2825ecd82405431b67f2ac43f559399' },
    { side: 'after', file: 'after.mp4', digest: '9e35a077e93bbb5b6a72258524ee753996a2cda42717299eb9bfa03a647c3328' },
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
    manifestDigest: 'e72009281ca3eb1244695f864c9f108ee8e5a9ee13ca841d137327308e5fe3f0',
    fileDigest: 'e72009281ca3eb1244695f864c9f108ee8e5a9ee13ca841d137327308e5fe3f0',
    frames: 369,
    tokens: 0,
  },
} as const;

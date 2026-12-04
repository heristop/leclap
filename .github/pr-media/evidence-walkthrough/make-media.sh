#!/usr/bin/env bash
# Regenerates this PR's evidence: a walkthrough of the evidence video LeClap itself renders.
# Run from the repository root with an FFmpeg that has drawtext (mise's or ffmpeg-static) on PATH.
set -euo pipefail
here=.github/pr-media/evidence-walkthrough
mkdir -p build/evidence-walkthrough-captures build/evidence-self
echo '{"project":{"name":"LeClap"}}' > build/evidence-self/leclap.config.json
ffmpeg -y -v error -f lavfi -i testsrc2=size=1280x720:rate=30 -t 8 -pix_fmt yuv420p build/evidence-walkthrough-captures/tour.mp4
# 1. The capture: an evidence-house walkthrough render of the bundled example.
leclap render evidence-house --content examples/evidence-walkthrough.content.json \
  --config build/evidence-self/leclap.config.json -o build/evidence-self/capture.mp4
# 2. The evidence: that render, explained step by step, with a synthesis card.
leclap render evidence-house --content "$here/content.json" --config build/evidence-self/leclap.config.json \
  --qc --poster --preview -o "$here/leclap-evidence-walkthrough-evidence.mp4"

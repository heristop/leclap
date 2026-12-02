#!/usr/bin/env bash
# Pairs the raw captures (build/pr-pnpm/raw, from capture.mjs) side by side as WebP.
set -euo pipefail
cd "$(dirname "$0")"
RAW=../../../build/pr-pnpm/raw
FF=$(mise which ffmpeg)
pair() { "$FF" -v error -y -i "$RAW/$1-before.png" -i "$RAW/$1-after.png" -filter_complex "[0][1]hstack,scale='min(2400,iw)':-2" -c:v libwebp -quality 82 "$2.webp"; }
pair quickstart-desktop quickstart-1440
pair quickstart-phone quickstart-390
pair faq-desktop faq-try-1440
pair faq-phone faq-try-390

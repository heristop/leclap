#!/usr/bin/env bash
# Pairs the raw captures (build/pr-faq/raw, from capture.mjs) side by side as WebP.
set -euo pipefail
cd "$(dirname "$0")"
RAW=../../../build/pr-faq/raw
FF=$(mise which ffmpeg)
pair() { "$FF" -v error -y -i "$RAW/$1-before.png" -i "$RAW/$1-after.png" -filter_complex "[0][1]hstack,scale='min(2400,iw)':-2" -c:v libwebp -quality 82 "$2.webp"; }
pair faq-desktop-light faq-1440-light
pair faq-desktop-dark faq-1440-dark
pair faq-phone-light faq-390-light
pair faq-phone-dark faq-390-dark

#!/usr/bin/env bash
# Pairs the raw captures (build/pr-headline/raw, from capture.mjs and film-capture.mjs) side by side as WebP.
set -euo pipefail
cd "$(dirname "$0")"
RAW=../../../build/pr-headline/raw
FF=$(mise which ffmpeg)
pair() { "$FF" -v error -y -i "$RAW/$1-before.png" -i "$RAW/$1-after.png" -filter_complex "[0][1]hstack,scale='min(2400,iw)':-2" -c:v libwebp -quality 82 "$2.webp"; }
pair hero-desktop hero-1440-dark
pair hero-phone hero-390-dark
pair band-desktop-light band-1440-light
pair band-desktop-dark band-1440-dark
pair band-phone-light band-390-light
pair film-desktop-light film-1440-light
pair film-desktop-dark film-1440-dark
pair film-phone-dark film-390-dark

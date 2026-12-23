#!/usr/bin/env bash
# The before/after evidence of the site's two films: the same seconds of each film, on main and on the branch.
#
#   BASE=<commit before the change> bash .github/pr-media/site-films-legibility/make-media.sh
#
# Needs ffmpeg with drawtext and libwebp on PATH, and the engine and the CLI built (pnpm build).
set -euo pipefail

cd "$(dirname "$0")/../../.."
here=.github/pr-media/site-films-legibility
work=build/site-films-legibility
films=apps/leclap-web/public/videos/films
base=${BASE:-16d045f379d36109dd740395b7624a3cf7bd4949}
mkdir -p "$work"

# cut <name> <film> <start> <seconds>: the same stretch of the film before and after.
cut() {
  local name=$1 film=$2 start=$3 seconds=$4
  git show "$base:$films/$film.mp4" > "$work/$name-film.mp4"
  ffmpeg -v error -y -ss "$start" -t "$seconds" -i "$work/$name-film.mp4" -an -c:v libx264 -crf 16 -pix_fmt yuv420p "$work/$name-before.mp4"
  ffmpeg -v error -y -ss "$start" -t "$seconds" -i "$films/$film.mp4" -an -c:v libx264 -crf 16 -pix_fmt yuv420p "$work/$name-after.mp4"
}

# still <name> <second> <width>: the two frames at that second of the stretch, side by side.
still() {
  ffmpeg -v error -y -ss "$2" -i "$work/$1-before.mp4" -ss "$2" -i "$work/$1-after.mp4" -frames:v 1 \
    -filter_complex "[0]scale=$3:-2[a];[1]scale=$3:-2,pad=iw+24:ih:24:0:white[b];[a][b]hstack" -c:v libwebp -quality 82 "$here/$1.webp"
}

cut template leclap-showcase-short.en 8.5 5
cut everywhere leclap-showcase-short.en 17 5
cut studio leclap-showcase-short.en 24.1 5
cut dive leclap-showcase-short-portrait.en 41.6 5
cut collect leclap-agentic.en 15 5
cut render leclap-agentic.en 20 5
cut address leclap-agentic.en 54 3.9

still template 2.9 960
still everywhere 3 960
still studio 3.1 960
still dive 3.4 480
still collect 2.3 960
still render 2.4 960
still address 3 960

cp "$here/content.json" "$work/"
node packages/leclap-cli/dist/index.js render evidence-house --content "$work/content.json" \
  --assets apps/leclap-web/public --poster --manifest --qc -o "$work/leclap-site-films-evidence.mp4"
cp "$work"/leclap-site-films-evidence.{mp4,webp} "$here/"

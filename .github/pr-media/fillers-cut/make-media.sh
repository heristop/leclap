#!/usr/bin/env bash
# Rebuilds the PR evidence video from two text-to-speech takes (macOS `say`, no third-party audio).
# Needs: macOS voices Thomas and Samantha, whisper-cli, LECLAP_WHISPER_MODEL=<ggml-base.bin>, a mise ffmpeg with
# drawtext on PATH, and the built CLI. Run from the repository root.
set -euo pipefail

work=build/fillers-evidence
cli="node packages/leclap-cli/dist/index.js"
mkdir -p "$work/takes"

say -v Thomas -o "$work/takes/fr.aiff" "Bonjour à tous. Aujourd'hui, euh, je voulais vous présenter le projet. Il avance bien, euh, et nous livrons, euh, demain matin."
say -v Samantha -o "$work/takes/en.aiff" "Hello everyone. Today, uh, I wanted to show you the project. It is going well, um, and we ship, uh, tomorrow morning."

for lang in fr en; do
  ffmpeg -y -v error -i "$work/takes/$lang.aiff" -f lavfi -i color=c=0x24304f:s=1280x720:r=30 -t 8.3 \
    -c:v libx264 -pix_fmt yuv420p -c:a aac -ar 44100 "$work/takes/$lang.mp4"

  for mode in before after; do
    fillers=false
    [ "$mode" = after ] && fillers=true
    node -e '
      const [file, lang, fillers] = process.argv.slice(1);
      const section = {
        type: "project_video",
        name: "take",
        options: fillers === "true" ? { trimSilence: { edges: false, fillers: { language: lang, model: "base" } } } : {},
        subtitles: { transcribe: { language: lang, model: "base" }, style: "boxed", karaoke: "word" },
      };
      const template = { meta: { name: "fillers" }, global: { musicEnabled: false, fps: 30, orientation: "landscape" }, sections: [section] };
      require("node:fs").writeFileSync(file, JSON.stringify(template, null, 2));
    ' "$work/takes/$lang-$mode.json" "$lang" "$fillers"
    $cli transcribe "$work/takes/$lang-$mode.json" --video "take=$work/takes/$lang.mp4" --assets "$work/takes"
    $cli render "$work/takes/$lang-$mode.json" --video "take=$work/takes/$lang.mp4" --assets "$work/takes" \
      --build "$work/takes/build-$lang-$mode" -o "$work/takes/$lang-$mode.render.mp4" -q
    # The engine's plain footage render pads the audio past the picture: cut it to the picture length.
    seconds=$(ffprobe -v error -select_streams v -show_entries stream=duration -of csv=p=0 "$work/takes/$lang-$mode.render.mp4")
    ffmpeg -y -v error -i "$work/takes/$lang-$mode.render.mp4" -t "$seconds" -c:v libx264 -pix_fmt yuv420p \
      -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -ar 44100 \
      "$work/$( [ $lang = fr ] && echo prfr || echo pren )-$mode.mp4"
  done
done

# The evidence shell mutes the clips it plays, so the takes ride in as the music bed, placed where each clip starts
# (measured on a first render: 8.0, 28.3, 39.5 and 51.95 s).
ffmpeg -y -v error -i "$work/prfr-before.mp4" -i "$work/prfr-after.mp4" -i "$work/pren-before.mp4" -i "$work/pren-after.mp4" \
  -filter_complex "[0:a]adelay=8000|8000[a];[1:a]adelay=28300|28300[b];[2:a]adelay=39500|39500[c];[3:a]adelay=51950|51950[d];[a][b][c][d]amix=inputs=4:normalize=0,apad=whole_dur=67" \
  -ar 44100 -ac 2 "$work/bed.wav"

cp .github/pr-media/fillers-cut/content.json "$work/content.json"
$cli render evidence-house --content "$work/content.json" --assets apps/leclap-web/public --poster --manifest --qc \
  -o "$work/out.mp4"

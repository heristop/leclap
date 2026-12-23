// The prose of the silence trimming (take.schemas.ts) and of its pinned hesitation cuts (transcribe.schemas.ts). Attached
// by describeSchemaDocs() (schema-docs.ts), keyed by schema then path.
import { FILLER_LANGUAGE_LIST } from '../core/footage/filler-languages';

export const TAKE_DOCS: Record<string, Record<string, string>> = {
  TrimSilenceSchema: {
    '0.edges': 'Trim the silence before the first word and after the last one (default true).',
    '0.gaps.minSilence': 'Shortest pause in seconds that is cut, 0.1..10 (default 0.6); shorter pauses are kept.',
    '0.gaps.margin': 'Seconds of each pause kept next to the speech around it, 0..2 (default 0.15).',
    '0.gaps.threshold': 'Level in dBFS below which audio counts as silence, -90..-10 (default -35).',
    '0.gaps': 'Also cut long pauses inside the take; {} enables it with the defaults.',
    '0.crossfade':
      'Join the kept pieces with a 10 ms crossfade of the audio, so the room tone runs through each join (default ' +
      'false: hard joins; always on when hesitations are cut).',
    '0.dissolve':
      'Blend the picture over 0.1 s at the joins that would jump inside one shot (default false: hard cuts). Joins too ' +
      'small to see and changes of camera stay hard, the length does not change, and the audio crossfades as with ' +
      'crossfade.',
    '0.fillers.language':
      `Spoken language: ${FILLER_LANGUAGE_LIST} (BCP-47 accepted). Defaults to subtitles.transcribe.language, else ` +
      'it is detected from the speech; no hesitation is cut when the detection is unsure or finds another one.',
    '0.fillers.model':
      'Whisper model (default small, 488 MB, downloaded once on opt-in). `base` finds fewer hesitations; `tiny` is not advised.',
    '0.fillers.words':
      'Extra entries to cut, such as discourse markers ("du coup", "you know"). They carry meaning, so none is ' +
      'cut unless listed here.',
    '0.fillers.margin': 'Seconds kept between a cut and the neighbouring real words, 0..0.2 (default 0.03).',
    '0.fillers':
      'Also cut the spoken hesitations ("euh", "um", "äh"). Whisper is prompted to write them down and only ' +
      'hints where they are; each cut is recomputed on the audio (the voiced sound next to the hint, never ' +
      'into a neighbouring word) and a hint with no plausible stretch is left alone. Node only, opt-in, and ' +
      'never implied by `true`. Measured, not guaranteed: it misses hesitations, and `leclap transcribe` pins ' +
      'the cuts in meta.resolved.fillers so a render repeats them without running Whisper. Without whisper.cpp or ' +
      'its model the hesitations stay in and the render says so (fillers_unavailable); the silences are still cut.',
    '1': 'Trim both edges and internal pauses with the default settings.',
    '':
      'Cut silence out of a recorded take (Node: one silencedetect pass per clip). The section gets shorter, so ' +
      'its length is only known once the clip is analysed. Hosts without the analysis (browser, on-device) ' +
      'pass precomputed windows as options.keep instead.',
  },
  FillerRecordSchema: {
    from: 'The section whose clip was analysed.',
    engine: 'Recogniser that found the hesitation hints.',
    model: 'Whisper model used.',
    language: 'Language the hesitations were looked for in (`und` when none could be told).',
    languageConfidence: 'How sure the detection was of the language, 0..1; absent when the template names it.',
    digest: 'sha256:<hex> of the source clip; a different clip makes the pin stale (fillers_stale).',
    params: 'Fingerprint of the filler options and the refinement the cuts came from; other ones make it stale.',
    cuts: 'Source windows cut out of the take, ascending (seconds).',
    closed: 'The same windows grown over the shorter pause next to each: cut instead of `cuts` when pauses are kept.',
    protect: 'Source spans of the real words around the cuts: a kept piece over one is never dropped.',
    speech: 'Source spans the real words are spoken in: no silence cut takes one, however quiet the voice.',
    dropped: 'Hesitation hints no plausible stretch was found for.',
    at: 'When the cuts were pinned (ISO 8601).',
    '': "How a section's spoken-hesitation cuts were found.",
  },
};

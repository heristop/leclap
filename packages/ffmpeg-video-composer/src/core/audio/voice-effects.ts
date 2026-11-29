// Creative voice effects for a section's own sound (`options.audioEffect`), as `-af` chain entries. The
// band/drive effects use filters every build has; the pitch effects need `asetrate`. A Node/static FFmpeg
// without it (capability probe) gets no pitch change instead of a failed render; an on-device engine built
// before the filter was added is not detected and fails until rebuilt. Pure.

export const AUDIO_EFFECTS = [
  'echo',
  'telephone',
  'muffled',
  'megaphone',
  'radio',
  'chipmunk',
  'deep',
  'room',
  'hall',
  'cathedral',
  'stadium',
  'vinyl',
  'bass-boost',
  'treble-boost',
] as const;

export type AudioEffect = (typeof AUDIO_EFFECTS)[number];

export interface VoiceEffectContext {
  /** The project audio sample rate the pitch shift is anchored to. */
  sampleRate: number;
  /** The build has `asetrate` (every full build, the on-device engine once rebuilt; a probed Node build without it sets this false). */
  pitch: boolean;
}

// Playback-rate ratio of each pitch effect: +7 semitones up, -5 semitones down.
const PITCH_FACTORS: Partial<Record<AudioEffect, number>> = { chipmunk: 1.5, deep: 0.75 };

// atempo accepts 0.5..100 per stage.
const ATEMPO_MIN = 0.5;
const ATEMPO_MAX = 100;

// Keeps the peak under -1 dBFS after any boost; the last entry of every effect that can raise the level.
const LIMITER = 'alimiter=limit=0.891:level=0:latency=1';

// Every effect that can raise the level works in 32-bit float planar: `aecho` and `equalizer` clamp to +-1 in
// the integer formats (and in `aecho` in every format), which the limiter cannot undo afterwards.
const FLOAT = 'aformat=sample_fmts=fltp';

// The worst case `aecho` sums to (in + every decay) * out; kept at or under this so it never reaches +-1.
const ECHO_HEADROOM = 0.95;

// A space is a multi-tap aecho (delays in ms, each tap quieter) whose wet tail is darkened by a lowpass, then
// limited. `aecho` and `lowpass` act on the whole signal, so the dry sound is softened a little too. The echo
// runs with its output gain scaled so the worst case stays under full scale, and the lost level is made up in
// float after the lowpass, before the limiter.
function space(delays: string, decays: string, tailHz: number, inGain = 0.8, outGain = 0.88): string[] {
  const worst = inGain + decays.split('|').reduce((sum, decay) => sum + Number(decay), 0);
  const safeOut = Math.min(outGain, ECHO_HEADROOM / worst);

  return [
    FLOAT,
    `aecho=${inGain}:${number(safeOut)}:${delays}:${decays}`,
    `lowpass=f=${tailHz}`,
    `volume=${number(outGain / safeOut)}`,
    LIMITER,
  ];
}

const BAND_EFFECTS: Partial<Record<AudioEffect, readonly string[]>> = {
  echo: ['aecho=0.8:0.7:60:0.4'],
  telephone: ['highpass=f=300', 'lowpass=f=3400'],
  muffled: ['lowpass=f=1200'],
  // Narrow band, upper-mid boost, hard 8:1 compression and a limiter that keeps the boosted level under -1 dBFS.
  megaphone: [
    'highpass=f=500',
    'lowpass=f=4000',
    'equalizer=f=1800:t=o:w=1:g=6',
    'acompressor=threshold=0.05:ratio=8:attack=5:release=80:makeup=4',
    LIMITER,
  ],
  room: space('15|27|41', '0.5|0.35|0.25', 7000, 0.8, 0.85),
  hall: space('40|75|120|180', '0.45|0.38|0.3|0.22', 6000),
  cathedral: space('90|170|260|380|520', '0.5|0.45|0.4|0.3|0.2', 4500, 0.7, 0.9),
  stadium: space('150|300|480|700|950', '0.5|0.45|0.4|0.3|0.2', 5000, 0.7, 0.9),
  // Band-limited and warm. The seeded crackle is left out: anoisesrc is not on the device filter list and a
  // second source cannot be mixed in a single -af chain.
  vinyl: ['highpass=f=60', 'lowpass=f=9000', 'equalizer=f=250:t=o:w=2:g=2.5', LIMITER],
  // Wide equalizer bands (bass/treble are not on device); the limiter absorbs the +9 dB.
  'bass-boost': [FLOAT, 'equalizer=f=90:t=o:w=2:g=9', LIMITER],
  'treble-boost': [FLOAT, 'equalizer=f=7000:t=o:w=2:g=9', LIMITER],
  // AM-radio band, wider than the telephone, a gentle mid lift and light levelling.
  radio: [
    'highpass=f=200',
    'lowpass=f=5000',
    'equalizer=f=1000:t=o:w=1.5:g=3',
    'acompressor=threshold=0.125:ratio=3:attack=10:release=150:makeup=2',
    LIMITER,
  ],
};

export function needsPitchShift(effect: AudioEffect): boolean {
  return PITCH_FACTORS[effect] !== undefined;
}

function number(value: number): string {
  return String(Number(value.toFixed(6)));
}

// The tempo that undoes the rate change, split into stages the atempo range accepts.
function tempoStages(ratio: number): string[] {
  const stages: string[] = [];
  let rest = ratio;

  while (rest < ATEMPO_MIN || rest > ATEMPO_MAX) {
    const stage = rest < ATEMPO_MIN ? ATEMPO_MIN : ATEMPO_MAX;

    stages.push(`atempo=${stage}`);
    rest /= stage;
  }

  return [...stages, `atempo=${number(rest)}`];
}

// Pin the input to the project rate first (the source may be 48 kHz), reinterpret it at factor times that
// rate (pitch and speed both move), resample back and slow/speed by 1/factor to restore the duration.
function pitchShift(factor: number, sampleRate: number): string[] {
  return [
    `aresample=${sampleRate}`,
    `asetrate=${Math.round(sampleRate * factor)}`,
    `aresample=${sampleRate}`,
    ...tempoStages(1 / factor),
  ];
}

export function audioEffectChain(effect: AudioEffect, context: VoiceEffectContext): string[] {
  const factor = PITCH_FACTORS[effect];

  if (factor === undefined) return [...(BAND_EFFECTS[effect] ?? [])];

  return context.pitch ? pitchShift(factor, context.sampleRate) : [];
}

// The most a recording may hold for an analysis pass, in one place. A small crafted file can decode to days of silence,
// so every pass counts what it reads and stops with an error past these; none ever cuts a recording short.

/** Longest sound or picture read as it comes (levels, picture steps, the transcriber's WAV): 6 hours. */
export const MAX_ANALYSIS_SECONDS = 6 * 3600;
/** Longest take whose hesitations are looked for: its samples are held for the pitch (691 MB at 16 kHz). */
export const MAX_HESITATION_SECONDS = 3 * 3600;
/** Most decoded samples held for any other pass (the beats of a track: 50 minutes at 22.05 kHz). */
export const MAX_SAMPLE_BYTES = 256 * 1024 * 1024;

/**
 * Most memory for a hole in the timestamps of the sound, which FFmpeg fills with one block of silence: 11 minutes at
 * 48 kHz in stereo, 22 in mono.
 */
export const MAX_HOLE_BYTES = 256 * 1024 * 1024;

/** "3 h", "50 min", "12 s". */
export function spokenLength(seconds: number): string {
  if (seconds < 120) return `${Math.round(seconds)} s`;

  const minutes = Math.round(seconds / 60);

  if (minutes < 120) return `${minutes} min`;

  const rest = minutes % 60;

  return `${Math.floor(minutes / 60)} h${rest > 0 ? ` ${rest} min` : ''}`;
}

/**
 * An output of nothing that names both streams, for a pass that decodes only one: put it right after the input. In
 * MPEG-TS FFmpeg counts from the first of the streams in use, so the sound read alone would start at its own zero, and
 * the cuts found on it would miss the render, which reads both.
 */
export const FILE_CLOCK: readonly string[] = '-map 0:v:0? -map 0:a:0? -c copy -t 0 -f null -'.split(' ');

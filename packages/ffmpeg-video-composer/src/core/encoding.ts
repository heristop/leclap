import type { ProjectConfig } from './types';
import { ffmpegAtLeast } from './ffmpeg-version';

/**
 * Pure encoder-argument helpers shared by the per-section SegmentBuilder and the final
 * transition-assembly pass in VideoEditor. Keeping them here (rather than as protected
 * SegmentBuilder methods) lets both paths honour the same hardware/codec constraints
 * without one depending on the other.
 */

/** The video encoder name for this platform — `codecConfig.videoCodec` (h264_mediacodec on device) or `h264`. */
export function resolveVideoCodec(config: ProjectConfig): string {
  // The default ProjectConfig sets videoCodec to '' (empty), so any falsy value must fall back to h264.
  const configured = config.codecConfig?.videoCodec;

  if (configured) {
    return configured;
  }

  return 'h264';
}

/** True when the selected encoder is a hardware one (h264_mediacodec / h264_videotoolbox). */
export function isHardwareCodec(config: ProjectConfig): boolean {
  const codec = resolveVideoCodec(config);

  return codec.includes('mediacodec') || codec.includes('videotoolbox');
}

/**
 * True for the on-device native engine (libopenh264 / mpeg4 / hardware encoders) — a LGPL FFmpeg
 * build with `--disable-gpl`, so GPL-only filters like `eq` are absent. The core remaps those to
 * LGPL equivalents (see FilterManager's eq→lutyuv). The server/web/Node default (`h264`/libx264) is
 * a full GPL-capable build and keeps the original filters.
 */
export function usesLgplEngine(config: ProjectConfig): boolean {
  const codec = resolveVideoCodec(config);

  return codec === 'libopenh264' || codec === 'mpeg4' || isHardwareCodec(config);
}

/** `-pix_fmt yuv420p` for software encoders; empty for hardware (the filtergraph sets the format). */
export function buildPixFmtArg(config: ProjectConfig): string {
  return isHardwareCodec(config) ? '' : '-pix_fmt yuv420p';
}

/**
 * Rec.709 limited-range colour-metadata **output flags** for re-encoded output. They set the encoder's
 * matrix + range, the two fields that actually decide how a browser converts YUV→RGB; a source tagged
 * `bt470bg`/full-range (`yuvj420p`) otherwise decodes frozen or wrong-coloured in real Chrome (the
 * malformed-tag decode bug). Appended on the **re-encode** paths (segment encodes + the final
 * transition/animation passes) — never the stream-copy concat, which inherits the tagged segments.
 *
 * Output flags alone do **not** rewrite a source's `color_primaries`/`color_trc` (those leak through
 * from the input frames), so they are a floor; `buildColorMetadataFilter` does the full override.
 */
export function buildColorMetadataArgs(config?: ProjectConfig, ffmpegVersion?: string | null): string {
  if (config && usesX264(config) && ffmpegAtLeast(ffmpegVersion, 7, 1)) {
    return X264_COLOR_PARAMS;
  }

  return '-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv';
}

/**
 * The same Rec.709/limited-range tags written by libx264 itself, into the bitstream VUI. From FFmpeg 7.1
 * the `-colorspace`/`-color_*` output options take part in filtergraph format negotiation, so on a
 * source tagged differently (or untagged) they insert a real matrix/range conversion instead of only
 * tagging. The encoder-level tags never touch pixels; `buildColorMetadataFilter` still tags the frames,
 * which is what the muxer's `colr` box is written from.
 */
export const X264_COLOR_PARAMS = '-x264-params colorprim=bt709:transfer=bt709:colormatrix=bt709:range=tv';

function usesX264(config: ProjectConfig): boolean {
  const codec = resolveVideoCodec(config);

  return codec === 'h264' || codec === 'libx264';
}

// Re-exported for the callers that predate core/ffmpeg-version.ts.
export { ffmpegAtLeast };

/**
 * The `setparams` filter that **forces** every colour field — matrix, primaries, transfer and range —
 * to Rec.709 / limited-range on the frames themselves. Unlike the output flags above this overrides a
 * malformed source (`bt470bg`/full-range) rather than inheriting it, and is encoder-agnostic (works on
 * libx264, libopenh264, mpeg4, the WASM core). `setparams` is pixel-neutral metadata, so it can sit
 * anywhere in the chain; the engine appends it as the final node of each segment's video filtergraph,
 * and downstream passes (concat-copy, xfade, overlay) inherit the corrected tags.
 */
export function buildColorMetadataFilter(): string {
  return 'setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709';
}

/**
 * A complex graph with `[out]` tagged like a segment's last node, as `[out.709]` (the pad to map). The passes over finished segments
 * need it because the BT.709 colour pass (core/bt709-colours.ts) un-labels every input as it enters.
 */
export function withColorMetadataOut(graph: string, out = 'vout'): string {
  return `${graph};[${out}]${buildColorMetadataFilter()}[${out}.709]`;
}

export type QualityTier = 'draft' | 'standard' | 'high';

// 'standard' MUST reproduce the historical hardcoded arguments exactly — it is the default tier and
// existing callers must see byte-identical commands.
const SOFTWARE_TIERS: Record<QualityTier, { crf: number; preset: string; bitrate: string }> = {
  draft: { crf: 30, preset: 'veryfast', bitrate: '6M' },
  standard: { crf: 23, preset: 'medium', bitrate: '12M' },
  high: { crf: 18, preset: 'slow', bitrate: '16M' },
};

const HARDWARE_TIER_BITRATES: Record<QualityTier, string> = { draft: '4M', standard: '8M', high: '12M' };
const OPENH264_TIER_BITRATES: Record<QualityTier, string> = { draft: '2M', standard: '4M', high: '6M' };
const MPEG4_TIER_QSCALE: Record<QualityTier, number> = { draft: 8, standard: 4, high: 2 };

/**
 * What a device encoder's bitrate is multiplied by for the output frame, from its short side: 1 up to 720
 * (every 720p format and below), 2 up to 1080, 4 above (4K). The tier tables below are the 720p values; a
 * frame of unknown size (no `videoConfig.scale`) keeps them.
 */
export function bitrateFactorFor(scale: string | undefined): number {
  const sides = (scale ?? '').split(':').map(Number);

  if (sides.length !== 2 || sides.some((side) => !(side > 0))) return 1;

  const shortSide = Math.min(...sides);

  if (shortSide <= 720) return 1;

  return shortSide <= 1080 ? 2 : 4;
}

/** The most pixels (width x height) OpenH264 opens an encoder for; past it, init fails (a 21:9 4K frame, 5040x2160). */
export const OPENH264_MAX_FRAME_PIXELS = 9_437_184;

/** Whether a "W:H" frame fits OpenH264's limit (a frame that cannot be read is let through). */
export function frameFitsOpenH264(scale: string | undefined): boolean {
  const [width, height] = (scale ?? '').split(':').map(Number);

  if (!(width > 0) || !(height > 0)) return true;

  return width * height <= OPENH264_MAX_FRAME_PIXELS;
}

function scaledBitrate(bitrate: string, config: ProjectConfig): string {
  const megabits = Number.parseInt(bitrate, 10);

  return `${megabits * bitrateFactorFor(config.videoConfig?.scale)}M`;
}

function isQualityTier(value: unknown): value is QualityTier {
  return typeof value === 'string' && Object.hasOwn(SOFTWARE_TIERS, value);
}

// Untyped callers (e.g. JSON-sourced config) can pass an unknown string; falling straight through
// to the tier tables would key-miss and produce `-crf undefined`. Guard against that here so every
// unrecognised value quietly resolves to 'standard' instead of corrupting the encoder args.
function resolveTier(config: ProjectConfig): QualityTier {
  const { qualityTier } = config;

  if (isQualityTier(qualityTier)) {
    return qualityTier;
  }

  return 'standard';
}

/**
 * The libx264-style { crf, preset, bitrate } triplet for the resolved quality tier. Shared by
 * `buildVideoEncoderArgs` (Node/server default codec) and the Node/browser `VideoSegment` encoding
 * branches, so a `qualityTier` change reaches every software-encoded path from one table.
 */
export function resolveSoftwareTier(config: ProjectConfig): { crf: number; preset: string; bitrate: string } {
  return SOFTWARE_TIERS[resolveTier(config)];
}

// H.264 Table A-1 from level 5.0 up: [level, MaxMBPS (macroblocks per second), MaxFS (macroblocks per frame)].
// A level has to satisfy both: 5.1 and 5.2 stop at 36864 macroblocks a frame, so a 21:9 4K frame needs 6.0.
const HIGH_LEVELS: ReadonlyArray<[string, number, number]> = [
  ['5.0', 589_824, 22_080],
  ['5.1', 983_040, 36_864],
  ['5.2', 2_073_600, 36_864],
  ['6.0', 4_177_920, 139_264],
  ['6.1', 8_355_840, 139_264],
  ['6.2', 16_711_680, 139_264],
];

// Level 4.2, the top of what x264 picks for 720p and 1080p up to 60 fps: nothing is pinned within it.
const LEVEL_4_2 = { macroblockRate: 522_240, frameSize: 8_704 };

/**
 * The `-level` a frame size and rate needs once it is past level 4.2 (4K): the lowest of 5.0 to 6.2 that fits
 * both the frame size and the macroblock rate, as x264 would pick. Null within 4.2 or past 6.2: x264 chooses.
 */
export function h264LevelFor(scale: string | undefined, fps: number | undefined): string | null {
  const [width, height] = (scale ?? '').split(':').map(Number);

  if (!width || !height) return null;

  const frameSize = Math.ceil(width / 16) * Math.ceil(height / 16);
  const macroblockRate = frameSize * (fps ?? 30);

  if (macroblockRate <= LEVEL_4_2.macroblockRate && frameSize <= LEVEL_4_2.frameSize) return null;

  return HIGH_LEVELS.find(([, rate, size]) => macroblockRate <= rate && frameSize <= size)?.[0] ?? null;
}

/** ` -level X` for the x264 encoder (`h264`/`libx264`) at a frame past level 4.2, else empty. */
export function h264LevelArg(config: ProjectConfig): string {
  const codec = resolveVideoCodec(config);
  const level =
    codec === 'h264' || codec === 'libx264' ? h264LevelFor(config.videoConfig?.scale, config.videoConfig?.fps) : null;

  return level ? ` -level ${level}` : '';
}

/**
 * Full `-c:v …` args for re-encoded clips. Defaults to the software (libx264-style) settings used
 * by the server/web. When a hardware encoder (h264_mediacodec / h264_videotoolbox on device) is
 * selected, the libx264-only flags (crf/tune/profile/preset) are dropped — those encoders reject
 * them — in favour of a bitrate target. (Color/image segments use the bare `-c:v ${resolveVideoCodec()}`.)
 */
export function buildVideoEncoderArgs(config: ProjectConfig): string {
  const codec = resolveVideoCodec(config);
  const tier = resolveTier(config);

  if (isHardwareCodec(config)) {
    return `-c:v ${codec} -b:v ${scaledBitrate(HARDWARE_TIER_BITRATES[tier], config)}`;
  }

  // mpeg4 (the on-device LGPL software encoder) takes quality/bitrate, not the libx264-only flags.
  if (codec === 'mpeg4') {
    return `-c:v mpeg4 -q:v ${MPEG4_TIER_QSCALE[tier]}`;
  }

  // libopenh264 (Cisco's LGPL-OK software H.264, used on-device) — bitrate-based; no libx264 flags.
  // OpenH264 only encodes Constrained Baseline, so no `-profile:v` (main/high is rejected or ignored). It picks
  // the level from the frame itself (5.1 at 4K 30 fps, checked with ffprobe) and ignores `-level`, so none is
  // pinned here. It refuses frames over OPENH264_MAX_FRAME_PIXELS (a 21:9 4K): validation flags them on device, and the Expo host retries at 1080p.
  if (codec === 'libopenh264') {
    return `-c:v libopenh264 -b:v ${scaledBitrate(OPENH264_TIER_BITRATES[tier], config)}`;
  }

  const software = resolveSoftwareTier(config);

  return `-c:v ${codec} -crf ${software.crf} -tune film -b:v ${software.bitrate} -profile:v high${h264LevelArg(config)} -preset ${config.hardwareConfig?.preset ?? software.preset}`;
}

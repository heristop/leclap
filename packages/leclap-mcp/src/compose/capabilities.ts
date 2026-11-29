import {
  FFmpegAvailability,
  FFmpegDetector,
  probeCapabilities,
  TemplateValidator,
  type CapabilityReport,
  type ValidationError,
} from 'ffmpeg-video-composer';

// The capability report of the FFmpeg compose_video renders with (system first, then ffmpeg-static, as
// the engine picks it). The engine caches the probe per binary and version, so after the first call this
// costs one `-version` spawn. Never rejects: a probe that cannot run says so feature by feature.
// The system FFmpeg's path is the configured binary (LECLAP_FFMPEG_PATH) when there is one, `system` for PATH.
export async function localCapabilities(): Promise<CapabilityReport> {
  const { availability, path } = await FFmpegDetector.detect();
  const rendering = availability === FFmpegAvailability.SYSTEM || availability === FFmpegAvailability.STATIC;

  return probeCapabilities({ binary: rendering && path && path !== 'system' ? path : 'ffmpeg' });
}

// `feature_unavailable` findings for validate_template, or undefined when there are none (or the probe
// itself failed — an advisory never turns a valid template into a tool error).
export async function capabilityWarnings(template: unknown): Promise<ValidationError[] | undefined> {
  try {
    const warnings = new TemplateValidator().getCapabilityWarnings(template, await localCapabilities());

    return warnings.length > 0 ? warnings : undefined;
  } catch {
    return undefined;
  }
}

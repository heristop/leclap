// The FFmpeg-capability policy of `leclap render`: a template that needs a filter the selected FFmpeg cannot run
// (drawtext without libfreetype, say) is refused before the render, because the engine would otherwise drop the
// filter and ship the video without it. `--allow-degraded` opts into that engine behaviour and says so.
import { accessSync, constants } from 'node:fs';
import path from 'node:path';
import { TemplateValidator, type CapabilityReport, type ValidationError } from 'ffmpeg-video-composer';
import { capabilityReport } from './diagnose-capabilities.js';
import { EngineFailure } from './render-errors.js';

/** The advisory a render prints for a missing feature (the shape of render-fit's `Advisory`). */
export interface MissingAdvisory {
  path: string;
  code: string;
  message: string;
  hint?: string;
  severity: 'warn';
  approx: false;
}

/** A feature the template needs that the FFmpeg cannot run, with the advisory the render prints for it. */
export interface MissingFeature {
  feature: string;
  advisory: MissingAdvisory;
  finding: ValidationError;
}

/** The absolute path of `ffmpeg` on PATH, else the name as given (the report names `ffmpeg` for the PATH one). */
export function resolveBinary(binary: string): string {
  if (path.isAbsolute(binary)) return binary;

  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    const candidate = path.join(dir, binary);

    try {
      accessSync(candidate, constants.X_OK);

      return candidate;
    } catch {
      // Not in this directory.
    }
  }

  return binary;
}

/** The capability report of the render's FFmpeg, or null when the probe is off or cannot run (never blocks a render). */
export async function renderCapabilities(): Promise<CapabilityReport | null> {
  if (process.env.FVC_CAPABILITY_PROBE === '0') return null;

  try {
    return await capabilityReport();
  } catch {
    return null;
  }
}

const NEEDS = /\bneeds (\w+), which\b/;

/** Every feature the template uses that `report` says this FFmpeg cannot run (the engine's `feature_unavailable`). */
export function missingFeatures(template: unknown, report: CapabilityReport | null): MissingFeature[] {
  const findings = new TemplateValidator().getCapabilityWarnings(template, report);
  const binary = report ? resolveBinary(report.ffmpeg.path) : '';

  return findings.map((finding) => {
    const message = finding.message.replace(/the FFmpeg at \S+/, `the FFmpeg at ${binary}`);

    return {
      feature: NEEDS.exec(finding.message)?.[1] ?? 'a filter',
      finding,
      advisory: {
        path: finding.path,
        code: finding.code,
        message,
        severity: 'warn',
        approx: false,
        ...(finding.hint && { hint: finding.hint }),
      },
    };
  });
}

/** The error that stops a render before it starts: each missing feature, where it is used, the FFmpeg and the fix. */
export function degradedFailure(missing: MissingFeature[]): EngineFailure {
  const lines = missing.flatMap(({ advisory }) => [
    `${advisory.path}: ${advisory.message}`,
    ...(advisory.hint ? [`  → ${advisory.hint}`] : []),
  ]);

  return new EngineFailure(
    [
      'This render would silently drop what the FFmpeg cannot run:',
      ...lines,
      'Install an FFmpeg that has it (run `leclap diagnose`), or pass --allow-degraded to render without it.',
    ].join('\n')
  );
}

/** `drawtext dropped`, `drawtext, loudnorm dropped`: the final line's suffix, empty when nothing was dropped. */
export function degradedSummary(features: readonly string[]): string {
  const unique = [...new Set(features)];

  return unique.length === 0 ? '' : `${unique.join(', ')} dropped`;
}

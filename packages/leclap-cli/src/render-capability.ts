// The FFmpeg-capability policy of `leclap render`: a template that needs a filter the selected FFmpeg cannot run
// (drawtext without libfreetype, say) is refused before the render, because the engine would otherwise drop the
// filter and ship the video without it. `--allow-degraded` opts into that engine behaviour and says so.
import { accessSync, constants } from 'node:fs';
import path from 'node:path';
import { TemplateValidator, type CapabilityReport, type ValidationError } from 'ffmpeg-video-composer';
import { sharedCapabilityReport } from './diagnose-capabilities.js';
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

const NEEDS = /\bneeds (\w+), which\b/;

// A report on which every feature is unusable: the findings it yields are the features the template uses at all.
const NOTHING_USABLE = {
  ffmpeg: { path: '', version: '' },
  features: new Proxy({}, { get: () => ({ usable: 'no', detail: '' }) }),
} as unknown as CapabilityReport;

/**
 * Every feature the template uses that this FFmpeg cannot run (the engine's `feature_unavailable`). The FFmpeg is
 * probed only when the template uses a probed feature at all. Unknown capabilities (probe off, probe failing, no
 * engine to ask) are no gate: an empty list, never a crash.
 */
export async function missingFeatures(template: unknown): Promise<MissingFeature[]> {
  try {
    if (process.env.FVC_CAPABILITY_PROBE === '0') return [];

    const validator = new TemplateValidator();

    if (validator.getCapabilityWarnings(template, NOTHING_USABLE).length === 0) return [];

    const report = await sharedCapabilityReport();
    const binary = resolveBinary(report.ffmpeg.path);

    return validator.getCapabilityWarnings(template, report).map((finding) => {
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
  } catch {
    return [];
  }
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

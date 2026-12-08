import path from 'node:path';

import {
  PosterError,
  posterDescriptor,
  renderPoster,
  type ProjectConfig,
  type TemplateDescriptor,
} from 'ffmpeg-video-composer';

// The poster of a compose_video render, written by the render worker right after a good compile: that is the
// process whose FFmpeg adapter is registered, and the render deadline still runs. The video is the deliverable, so
// a poster that cannot be made becomes a warning, never a failure.
export interface PosterRequest {
  // Seconds into the video; the engine's default moment (global.poster.at, else the first comparison hold) without it.
  at?: number;
}

export interface PosterOutcome {
  posterPath?: string;
  posterAt?: number;
  posterWarnings?: string[];
}

export async function writePoster(
  outputPath: string,
  template: TemplateDescriptor,
  projectConfig: ProjectConfig,
  request: PosterRequest
): Promise<PosterOutcome> {
  const { dir, name } = path.parse(outputPath);
  const out = path.join(dir, `${name}.webp`);

  try {
    const result = await renderPoster(
      outputPath,
      posterDescriptor(template, { fields: projectConfig.fields, project: projectConfig.project }),
      {
        at: request.at,
        out,
        assetsDir: projectConfig.assetsDir,
        fontDirs: projectConfig.fontDirs,
      }
    );

    return {
      posterPath: result.path,
      posterAt: result.at,
      ...(result.warnings?.length ? { posterWarnings: result.warnings } : {}),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = error instanceof PosterError ? error.code : 'poster_failed';

    return { posterWarnings: [`${code}: ${message}`] };
  }
}

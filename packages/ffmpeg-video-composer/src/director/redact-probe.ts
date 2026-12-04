// The capture size of every video/project_video section with `options.redact`, read before any segment builds:
// the redaction is lowered in capture pixels (editor/presets/redact-chain.ts), so it needs the source's own size.
// A capture that cannot be probed stays unrecorded and the section's build stops with `redact_unavailable`; a rect
// fully outside the capture stops here, before anything encodes.

import type { FFMpegInfos, ProjectBuildInfos, Section } from '@/core/types';
import { outwardRect } from '../editor/presets/redact-chain';
import { footageSource, probeFootage, type FootageSourceDeps } from './footage-source';

function displaySize(infos: FFMpegInfos): { w: number; h: number } | null {
  if (!infos.width || !infos.height) return null;

  const turned = (infos.traits?.rotation ?? 0) % 180 !== 0;

  return turned ? { w: infos.height, h: infos.width } : { w: infos.width, h: infos.height };
}

async function captureSize(deps: FootageSourceDeps, section: Section): Promise<{ w: number; h: number } | null> {
  const source = await footageSource(deps, section);
  const infos = source ? await probeFootage(deps, source) : null;

  return infos ? displaySize(infos) : null;
}

/** Probes each redacting section's capture into `buildInfos.redactSources`, rejecting a rect past it. */
export async function recordRedactSources(
  deps: FootageSourceDeps,
  sections: readonly Section[],
  buildInfos: ProjectBuildInfos
): Promise<void> {
  const owners = sections.filter(
    (section) => (section.type === 'video' || section.type === 'project_video') && section.options?.redact?.length
  );

  const sizes = await Promise.all(owners.map((section) => captureSize(deps, section)));

  for (const [index, size] of sizes.entries()) {
    if (!size) continue;

    for (const rect of owners[index].options?.redact ?? []) outwardRect(rect, { width: size.w, height: size.h });

    buildInfos.redactSources = { ...buildInfos.redactSources, [owners[index].name]: size };
  }
}

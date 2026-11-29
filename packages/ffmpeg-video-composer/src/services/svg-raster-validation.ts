// image_svg_unsupported: an SVG image (global.watermark, a section picture, an input) on a host with no
// SVG rasteriser (the browser and React Native; the Node entry has one).

import { SVG_EXPORT_HINT, hasSvgRasteriser, isSvgUrl } from '@/core/svg-raster';
import type { TemplateDescriptor } from '@/core/types';
import type { ValidationError } from './validation/types';

function svgError(path: string, url: string): ValidationError {
  return {
    path,
    code: 'image_svg_unsupported',
    message: `${path}: "${url}" is an SVG, which this host cannot draw`,
    hint: SVG_EXPORT_HINT,
    kind: 'judgement',
  };
}

type UrlRef = [path: string, url: unknown];

function sectionUrls(section: NonNullable<TemplateDescriptor['sections']>[number], i: number): UrlRef[] {
  const picture = (section.options as Record<string, unknown> | undefined)?.pictureUrl;
  const inputs = (section.inputs ?? []).map((input, j): UrlRef => [`sections[${i}].inputs[${j}].url`, input.url]);

  return [[`sections[${i}].options.pictureUrl`, picture], ...inputs];
}

function svgUrls(template: TemplateDescriptor): UrlRef[] {
  const animations = (template.global?.animations ?? []).map((animation, i): UrlRef => [
    `global.animations[${i}].url`,
    animation.url,
  ]);

  return [
    ['global.watermark.url', template.global?.watermark?.url],
    ...animations,
    ...(template.sections ?? []).flatMap(sectionUrls),
  ];
}

export function validateSvgImages(template: TemplateDescriptor): ValidationError[] {
  if (hasSvgRasteriser()) return [];

  return svgUrls(template).flatMap(([path, url]) =>
    typeof url === 'string' && isSvgUrl(url) ? [svgError(path, url)] : []
  );
}

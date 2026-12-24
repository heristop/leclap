// Section layouts (schemas/layout.schemas.ts) beyond the schema: the section type must render a frame,
// every pane source must name something drawable, a walkthrough's a capture, and a wipe must start inside the
// section.

import type { TemplateDescriptor } from '../schemas/template.schemas';
import { LAYOUT_SECTION_TYPES, type SectionLayout } from '../schemas/layout.schemas';
import {
  comparisonFrame,
  comparisonTimeline,
  paneRects,
  type ComparisonTimeline,
} from '@/core/layout/comparison-timeline';
import type { Size } from '@/core/layout/comparison-geometry';
import { closeUpRefusal } from '../core/layout/comparison-still-refusal';
import { wipeRegionRefusal, wipeSizeRefusal } from '../core/layout/comparison-wipe-refusal';
import { classifyLayoutSource, type LayoutSectionRef } from '@/core/layout/sources';
import { walkthroughRect } from '../core/layout/walkthrough-geometry';
import { nearest } from './validation/suggest';
import type { ValidationError } from './validation/types';

interface LayoutOwner {
  name?: string;
  type: string;
  layout?: SectionLayout;
  options?: { duration?: number };
}

function refsOf(layout: SectionLayout): Array<{ ref: string; path: string }> {
  if (layout.type === 'split') return layout.sources.map((ref, index) => ({ ref, path: `sources[${index}]` }));

  if (layout.type === 'comparison') {
    return layout.panes.map((pane, index) => ({ ref: pane.source, path: `panes[${index}].source` }));
  }

  if (layout.type === 'walkthrough') return [{ ref: layout.source, path: 'source' }];

  return [
    { ref: layout.before, path: 'before' },
    { ref: layout.after, path: 'after' },
  ];
}

function sourceErrors(
  owner: LayoutOwner,
  sections: readonly LayoutSectionRef[],
  path: string,
  bindings?: Readonly<Record<string, string>>
): ValidationError[] {
  const names = sections.flatMap((section) => (section.name ? [section.name] : []));

  return refsOf(owner.layout as SectionLayout).flatMap(({ ref, path: field }) => {
    if (classifyLayoutSource(ref, sections, owner.name ?? '', bindings)) return [];

    const suggestion = nearest(ref, names);
    const named = names.includes(ref);

    return [
      {
        path: `${path}.layout.${field}`,
        message: named
          ? `section "${ref}" shows no media a pane can reuse (no backgroundColor, pictureUrl, videoUrl or clip)`
          : `"${ref}" is not a section name, a media URL/path or a #RRGGBB colour`,
        code: 'unknown_layout_source',
        hint: 'Name a color_background, image_background, video or project_video section, a media URL, or a #colour.',
        ...(suggestion && !named ? { suggestion, kind: 'judgement' as const } : {}),
      },
    ];
  });
}

const NOT_A_CAPTURE: Record<string, string> = {
  color: 'a colour',
  self: 'its own section',
  clip: 'a section with no media file',
};

// A walkthrough shows one capture: a colour, a section or the section itself would pass as a pane source and fail
// at render (editor/presets/layout-walkthrough.ts).
function walkthroughSourceErrors(
  owner: LayoutOwner,
  sections: readonly LayoutSectionRef[],
  path: string,
  bindings?: Readonly<Record<string, string>>
): ValidationError[] {
  const layout = owner.layout;

  if (layout?.type !== 'walkthrough') return [];

  const source = classifyLayoutSource(layout.source, sections, owner.name ?? '', bindings);

  // A project_video section naming itself shows its own recording, bound at render.
  if (!source || source.kind === 'media' || (source.kind === 'self' && owner.type === 'project_video')) return [];

  return [
    {
      path: `${path}.layout.source`,
      message: `"${layout.source}" names ${NOT_A_CAPTURE[source.kind]}, and a walkthrough shows one capture`,
      code: 'walkthrough_source_not_capture',
      hint: 'Name the capture: a media path or URL, a --video binding, or the project_video section itself.',
    },
  ];
}

function wipeErrors(owner: LayoutOwner, path: string): ValidationError[] {
  const layout = owner.layout;
  const duration = owner.options?.duration;

  if (layout?.type !== 'before-after' || duration === undefined || layout.wipe.at < duration) return [];

  return [
    {
      path: `${path}.layout.wipe.at`,
      message: `the wipe starts at ${layout.wipe.at}s, at or after the section end (${duration}s): it never shows`,
      code: 'layout_wipe_out_of_range',
      hint: 'Start the wipe inside the section, leaving it time to finish.',
      kind: 'judgement',
    },
  ];
}

type Comparison = Extract<SectionLayout, { type: 'comparison' }>;
type Check = (layout: Comparison, timeline: ComparisonTimeline) => { message: string; hint: string } | undefined;

// A focus aimed at its rect, at a time; one that follows a pointer reads neither (layout-comparison-camera-follow.ts).
function aimed(focus: Comparison['focus']): Comparison['focus'] {
  return focus?.follow && focus.follow !== 'region' ? undefined : focus;
}

const comparisonChecks: Array<[string, Check]> = [
  [
    'comparison_hold_out_of_range',
    ({ duration, hold }, { slowmoExtra }) =>
      hold && hold.at >= duration + slowmoExtra
        ? {
            message: `hold.at ${hold.at}s is at or after the end of the captures (${duration + slowmoExtra}s): the freeze never shows`,
            hint: 'Start the hold inside the captures; it is read after the slow-motion stretch.',
          }
        : undefined,
  ],
  [
    'comparison_focus_window',
    ({ focus }, { zoom, focus: pass }) =>
      aimed(focus) &&
      zoom &&
      !(zoom.ramp > 0 && zoom.ramp <= zoom.at && zoom.at < zoom.until && zoom.until + zoom.ramp <= pass)
        ? {
            message: `the zoom window (at ${zoom.at}s, until ${zoom.until}s, ramp ${zoom.ramp}s) does not fit the focus pass (${pass}s)`,
            hint: 'Keep 0 < ramp <= at < until and until + ramp within the section; the zoom ramps in before at and out after until.',
          }
        : undefined,
  ],
  [
    'comparison_rect_missing',
    ({ focus, spotlight }) =>
      [aimed(focus), spotlight].some((entry) => entry && !entry.rect && !entry.rects)
        ? {
            message: 'a focus or spotlight names no rect: give rect, or rects for one per pane',
            hint: 'Add rect: [x, y, w, h], or rects: [before, after].',
          }
        : undefined,
  ],
  [
    'comparison_focus_delay',
    ({ focus, hold }) =>
      focus?.delay !== undefined && !hold
        ? {
            message: 'a zoom delay waits inside the hold, and this comparison has no hold',
            hint: 'Add a hold long enough for the delay and both ramps, or drop focus.delay.',
          }
        : undefined,
  ],
  [
    'comparison_slowmo_out_of_range',
    ({ duration, slowmo }) =>
      slowmo && slowmo.at + slowmo.span > duration
        ? {
            message: `slowmo ends at ${slowmo.at + slowmo.span}s, after the captures (${duration}s)`,
            hint: 'Keep slowmo.at + slowmo.span within duration.',
          }
        : undefined,
  ],
  [
    'comparison_outline_needs_hold',
    ({ outline, hold }) =>
      outline && !hold
        ? {
            message: 'an outline is drawn for the hold, and this comparison has no hold',
            hint: 'Add a hold, or drop the outline.',
          }
        : undefined,
  ],
  [
    'comparison_spotlight_needs_hold',
    // A plain spotlight lights the whole focus pass without a hold; one that follows the zoom is drawn for the hold.
    ({ spotlight, hold }) =>
      spotlight?.follow && !hold
        ? {
            message: 'a follow spotlight is drawn for the hold, and this comparison has no hold',
            hint: 'Add a hold, or drop spotlight.follow: a plain spotlight lights the whole pass without one.',
          }
        : undefined,
  ],
  // The wipe refusals the lowering throws (core/layout/comparison-wipe-refusal.ts), reported before the render.
  ['comparison_wipe_rects', (layout) => (layout.reveal === 'wipe' ? wipeRegionRefusal(layout) : undefined)],
  ['comparison_wipe_sizes', (layout) => (layout.reveal === 'wipe' ? wipeSizeRefusal(layout) : undefined)],
];

// Padding, gap, top and bottom that leave a pane no width or height: FFmpeg cannot pad or scale to it. A fit pane
// is floored at 2 px (core/layout/comparison-geometry.ts), so 2 px or less is no room either.
function collapsedPane(layout: Comparison, frame: Size, path: string): ValidationError[] {
  const rect = paneRects(layout, frame).find((pane) => pane.w <= 2 || pane.h <= 2);

  if (!rect) return [];

  return [
    {
      path: `${path}.layout.geometry`,
      message: `the geometry leaves each pane ${rect.w}x${rect.h} on the ${frame.w}x${frame.h} frame: there is nothing to draw`,
      code: 'comparison_pane_collapsed',
      hint: 'Lower geometry.padding, gap, top or bottom (px at 1280 wide) until both panes keep some room.',
      kind: 'judgement',
    },
  ];
}

// `wipe` sets the look of a wipe reveal: on a side-by-side comparison it would silently do nothing.
function unusedWipe(layout: Comparison, path: string): ValidationError[] {
  if (layout.wipe === undefined || layout.reveal === 'wipe') return [];

  return [
    {
      path: `${path}.layout.wipe`,
      message: 'wipe sets the look of a wipe reveal, and this comparison shows its panes side by side',
      code: 'comparison_wipe_unused',
      hint: 'Add reveal: "wipe", or drop the wipe key.',
      kind: 'judgement',
    },
  ];
}

// A crop past the size its pane declares. The probed size is checked before the render (director/comparison-probe.ts).
function cropErrors(layout: Comparison, path: string): ValidationError[] {
  return layout.panes.flatMap(({ crop, size }, index) => {
    if (!crop || !size || (crop.x + crop.w <= size[0] && crop.y + crop.h <= size[1])) return [];

    return [
      {
        path: `${path}.layout.panes[${index}].crop`,
        message: `the crop ends at ${crop.x + crop.w}x${crop.y + crop.h}, past the ${size.join('x')} capture`,
        code: 'comparison_crop_outside_source',
        hint: 'A crop is in capture pixels: keep x + w and y + h inside panes[].size.',
      },
    ];
  });
}

function comparisonErrors(owner: LayoutOwner, path: string, fps: number, frame: Size): ValidationError[] {
  const layout = owner.layout;

  if (layout?.type !== 'comparison') return [];

  const timeline = comparisonTimeline(layout, fps);
  const checked = comparisonChecks.flatMap(([code, check]) => {
    const found = check(layout, timeline);

    return found ? [{ ...found, path: `${path}.layout`, code, kind: 'judgement' as const }] : [];
  });

  const refusal = closeUpRefusal(layout);
  const alone = refusal ? [{ ...refusal, path: `${path}.layout`, kind: 'judgement' as const }] : [];

  return [
    ...alone,
    ...checked,
    ...cropErrors(layout, path),
    ...unusedWipe(layout, path),
    ...collapsedPane(layout, frame, path),
  ];
}

// The walkthrough pane is authored pixels, checked on the authored frame (core/layout/walkthrough-geometry.ts): a
// padding, top and bottom, or a fixed pane, that leave it 2 px or less has nothing to scale or pad to, and FFmpeg
// would fail on it.
function walkthroughPaneErrors(owner: LayoutOwner, path: string, frame: Size): ValidationError[] {
  const layout = owner.layout;

  if (layout?.type !== 'walkthrough') return [];

  const rect = walkthroughRect(layout, frame);

  if (rect.w > 2 && rect.h > 2) return [];

  return [
    {
      path: `${path}.layout.geometry`,
      message: `the geometry leaves the walkthrough pane ${rect.w}x${rect.h} on the ${frame.w}x${frame.h} frame: there is nothing to draw`,
      code: 'walkthrough_pane_collapsed',
      hint: 'Lower geometry.padding, top or bottom (px of that frame), or give geometry.pane more than 2 px each way.',
      kind: 'judgement',
    },
  ];
}

export function validateLayouts(
  template: TemplateDescriptor,
  bindings?: Readonly<Record<string, string>>
): ValidationError[] {
  const sections = (template.sections ?? []) as unknown as LayoutOwner[];
  const fps = template.global?.fps ?? 30;
  const frame = comparisonFrame(template);

  return sections.flatMap((section, index) => {
    const path = `sections[${index}]`;

    if (!section.layout) return [];

    if (!(LAYOUT_SECTION_TYPES as readonly string[]).includes(section.type)) {
      return [
        {
          path: `${path}.layout`,
          message: `a ${section.type} section has no frame to lay out; layout works on ${LAYOUT_SECTION_TYPES.join(', ')}`,
          code: 'layout_unsupported_section',
          hint: 'Move the layout to a color_background (or image/video) section.',
          kind: 'judgement',
        },
      ];
    }

    return [
      ...sourceErrors(section, sections as LayoutSectionRef[], path, bindings),
      ...walkthroughSourceErrors(section, sections as LayoutSectionRef[], path, bindings),
      ...wipeErrors(section, path),
      ...comparisonErrors(section, path, fps, frame),
      ...walkthroughPaneErrors(section, path, frame),
    ];
  });
}

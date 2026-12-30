import ImageBackground from '../../editor/segments/ImageBackgroundSegment';
import ProjectVideo from '../../editor/segments/ProjectVideoSegment';
import Video from '../../editor/segments/VideoSegment';
import ColorBackground from '../../editor/segments/ColorBackgroundSegment';
import type { Section, ProjectConfig } from '@/core/types';
import type SegmentBuilder from '../SegmentBuilder';

import { container } from 'tsyringe';

const segmentClasses: Partial<Record<string, typeof SegmentBuilder>> = {
  video: Video,
  project_video: ProjectVideo,
  image_background: ImageBackground,
  color_background: ColorBackground,
};

export default class SegmentFactory {
  constructor(private readonly projectConfig: ProjectConfig) {}

  create(section: Section): SegmentBuilder {
    const SegmentClass = segmentClasses[section.type];

    if (!SegmentClass) {
      throw new Error(`Unsupported segment type: ${section.type}`);
    }

    const segment = container.resolve<SegmentBuilder>(SegmentClass);

    // Attach projectConfig to segment before hydration (will be available in Project model)
    if (section.type === 'project_video') {
      segment.getProject().config = this.projectConfig;
    }

    return segment.hydrate(section);
  }
}

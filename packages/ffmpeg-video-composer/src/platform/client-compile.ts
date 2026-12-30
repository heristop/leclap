import { container } from 'tsyringe';
import type Project from '../core/models/Project';
import type Template from '../core/models/Template';
import TemplateConcreteBuilder from '../director/TemplateConcreteBuilder';
import TemplateDirector from '../director/TemplateDirector';
import AnimationComposer from '../editor/AnimationComposer';
import MusicComposer from '../editor/MusicComposer';
import VideoEditor from '../editor/VideoEditor';
import VariableManager from '../editor/managers/VariableManager';
import type AbstractEventManager from './AbstractEventManager';
import { attachCompilationListeners } from './compilation-listeners';
import type AbstractFFmpeg from './ffmpeg/AbstractFFmpeg';
import type AbstractFilesystem from './filesystem/AbstractFilesystem';
import type AbstractLogger from './logging/AbstractLogger';

// Some client bundlers (notably Metro) can lose the decorator metadata needed to construct the director.
function manualDirector(): TemplateDirector {
  const project = container.resolve<Project>('project');
  const template = container.resolve<Template>('template');
  const logger = container.resolve<AbstractLogger>('logger');
  const ffmpegAdapter = container.resolve<AbstractFFmpeg>('ffmpegAdapter');
  const filesystemAdapter = container.resolve<AbstractFilesystem>('filesystemAdapter');
  const deps = { project, template, logger, ffmpegAdapter, filesystemAdapter };
  const musicComposer = new MusicComposer(project, template, logger, ffmpegAdapter, filesystemAdapter);
  const animationComposer = new AnimationComposer({ ...deps, variableManager: new VariableManager(template, project) });
  const videoEditor = new VideoEditor(
    project,
    template,
    musicComposer,
    animationComposer,
    logger,
    ffmpegAdapter,
    filesystemAdapter
  );
  const concreteBuilder = new TemplateConcreteBuilder(project, logger, ffmpegAdapter, filesystemAdapter);

  return new TemplateDirector(container.resolve<AbstractEventManager>('eventManager'), videoEditor, {
    ...deps,
    concreteBuilder,
    musicComposer,
  });
}

export function resolveClientDirector(platform: 'browser' | 'device'): TemplateDirector {
  try {
    const director = container.resolve(TemplateDirector);

    if (platform === 'browser') console.log('[Browser Compile] Used DI container for instantiation');

    return director;
  } catch (error) {
    if (platform === 'browser') {
      console.warn('[Browser Compile] DI container failed, falling back to manual instantiation:', error);
    }
    const director = manualDirector();

    if (platform === 'browser') console.log('[Browser Compile] Created instances with manual instantiation');

    return director;
  }
}

export async function renderClientVideo(
  director: TemplateDirector,
  onProgress: ((progress: number) => void) | undefined,
  missingOutput: string
): Promise<string> {
  const { getError, detach } = attachCompilationListeners(director.events, onProgress);

  try {
    const output = await director.construct();

    if (!output) throw getError() ?? new Error(missingOutput);

    return output;
  } finally {
    detach();
  }
}

import { container } from 'tsyringe';
import Project from '../core/models/Project';
import Segment from '../core/models/Segment';
import Template from '../core/models/Template';
import TemplateConcreteBuilder from '../director/TemplateConcreteBuilder';
import TemplateDirector from '../director/TemplateDirector';
import type AbstractEventManager from '../platform/AbstractEventManager';
import AnimationComposer from './AnimationComposer';
import MusicComposer from './MusicComposer';
import VideoEditor from './VideoEditor';
import { registerEditorManagers } from './managers/register-managers';

// Services are registered once per platform. The browser and device replace the models for each compile.
export function registerEditorServices(eventManager: AbstractEventManager): void {
  container.registerInstance('eventManager', eventManager);
  registerEditorManagers();
  container.register('VideoEditor', { useClass: VideoEditor });
  container.register('MusicComposer', { useClass: MusicComposer });
  container.register('AnimationComposer', { useClass: AnimationComposer });
  container.register('TemplateConcreteBuilder', { useClass: TemplateConcreteBuilder });
  container.register('TemplateDirector', { useClass: TemplateDirector });
}

export function registerModels(template = new Template()): void {
  container.registerInstance('project', new Project());
  container.registerInstance('template', template);
  container.registerInstance('segment', new Segment());
}

import { singleton } from 'tsyringe';
import AbstractEventManager, { createEventEmitter, type IEventEmitter } from './AbstractEventManager';

@singleton()
export default class BrowserEventManager extends AbstractEventManager {
  private readonly emitter = createEventEmitter();

  connect(): IEventEmitter {
    return this.emitter;
  }
}

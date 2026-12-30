import { singleton } from 'tsyringe';
import AbstractEventManager, { createEventEmitter, type IEventEmitter } from './AbstractEventManager';

@singleton()
export default class EventManager extends AbstractEventManager {
  connect(): IEventEmitter {
    // Each Node director owns its emitter. Preserve the native EventTarget API as well.
    return Object.assign(new EventTarget(), createEventEmitter());
  }
}

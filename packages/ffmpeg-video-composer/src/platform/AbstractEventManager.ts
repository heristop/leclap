type EventCallback = (...args: unknown[]) => void;

export interface IEventEmitter {
  on(event: string, callback: EventCallback): this;
  emit(event: string, ...args: unknown[]): boolean;
  off?(event: string, callback: EventCallback): this;
  removeAllListeners?(event?: string): this;
}

export function createEventEmitter(): IEventEmitter {
  // Keep duplicate registrations in order. Each off() removes only the first matching callback.
  const events = new Map<string, EventCallback[]>();

  return {
    on(event, callback) {
      const listeners = events.get(event) ?? [];
      listeners.push(callback);
      events.set(event, listeners);

      return this;
    },
    emit(event, ...args) {
      const listeners = events.get(event);

      if (!listeners) return false;

      for (const listener of listeners) listener(...args);

      return true;
    },
    off(event, callback) {
      const listeners = events.get(event);
      const index = listeners?.indexOf(callback) ?? -1;

      if (index >= 0) listeners?.splice(index, 1);

      return this;
    },
    removeAllListeners(event) {
      if (!event) {
        events.clear();

        return this;
      }
      events.delete(event);

      return this;
    },
  };
}

export default abstract class AbstractEventManager {
  abstract connect(): IEventEmitter;
}

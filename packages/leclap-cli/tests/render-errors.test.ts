import { describe, expect, it } from 'vitest';
import { errorMessage } from '../src/render-errors.js';

// A refused repeat reaches the render command as the engine's RepeatError: the CLI prints its one-line
// message (path, reason and finding code), never the stack.
class RepeatError extends Error {
  constructor(code: string, path: string, message: string) {
    super(`${path}: ${message} (${code})`);
    this.name = 'RepeatError';
  }
}

describe('errorMessage', () => {
  it('prints a refused repeat as a single line with its path and code', () => {
    const message = errorMessage(new RepeatError('repeat_empty', 'sections[1].repeat.over', 'no items'));

    expect(message).toBe('sections[1].repeat.over: no items (repeat_empty)');
    expect(message).not.toContain('\n');
  });
});

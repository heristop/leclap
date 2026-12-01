import { describe, expect, it } from 'vitest';
import { rememberBounded } from '@/utils/bounded-cache';

// Module-level caches in a long-lived host (the MCP server, the studio, a browser tab) live as long as the process:
// keyed by file digest, mtime or font instance, an unbounded one grows with every render.
describe('rememberBounded', () => {
  it('keeps at most `limit` entries, dropping the oldest first', () => {
    const cache = new Map<string, number>();

    for (let at = 0; at < 10; at++) rememberBounded(cache, `k${at}`, at, 4);

    expect([...cache.keys()]).toEqual(['k6', 'k7', 'k8', 'k9']);
  });

  it('refreshes a key it already holds without evicting another', () => {
    const cache = new Map<string, number>([
      ['a', 1],
      ['b', 2],
    ]);

    rememberBounded(cache, 'a', 3, 2);
    rememberBounded(cache, 'c', 4, 2);

    expect([...cache.entries()]).toEqual([
      ['a', 3],
      ['c', 4],
    ]);
  });

  it('returns the value it stored', () => {
    expect(rememberBounded(new Map<string, string>(), 'k', 'v', 1)).toBe('v');
  });
});

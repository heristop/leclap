/**
 * Stores `value` under `key` and drops the oldest entries past `limit` (a Map iterates in insertion order; a key
 * stored again moves to the end). For the module-level caches a long-lived host keeps for the whole process: file
 * digests, font instances, analysis results. Eviction only ever costs a recomputation, never a different result.
 */
export function rememberBounded<K, V>(cache: Map<K, V>, key: K, value: V, limit: number): V {
  cache.delete(key);
  cache.set(key, value);

  for (const oldest of cache.keys()) {
    if (cache.size <= limit) break;

    cache.delete(oldest);
  }

  return value;
}

// Array and Map helpers for what Hermes (the phone's JavaScript engine) lacks: `findLast`, `findLastIndex` and
// `Map.groupBy` (and the copying `toSorted`, written as `[...x].sort()` where it was used; `reversed` stands in for
// `toReversed`). They run on device, so this module imports nothing and each helper keeps the standard behaviour.

/** The last item `match` accepts, as `Array.prototype.findLast`. */
export function findLast<T>(items: readonly T[], match: (item: T, index: number) => boolean): T | undefined {
  for (let index = items.length - 1; index >= 0; index--) {
    if (match(items[index], index)) return items[index];
  }

  return undefined;
}

/** The index of the last item `match` accepts, or -1, as `Array.prototype.findLastIndex`. */
export function findLastIndex<T>(items: readonly T[], match: (item: T, index: number) => boolean): number {
  for (let index = items.length - 1; index >= 0; index--) {
    if (match(items[index], index)) return index;
  }

  return -1;
}

/** The items grouped under the key each one maps to, in first-seen order, as `Map.groupBy`. */
export function groupBy<T, K>(items: Iterable<T>, key: (item: T, index: number) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  let index = 0;

  for (const item of items) {
    const group = key(item, index++);
    const members = groups.get(group);

    if (!members) {
      groups.set(group, [item]);
      continue;
    }

    members.push(item);
  }

  return groups;
}

/** A reversed copy, as `Array.prototype.toReversed`. */
export function reversed<T>(items: readonly T[]): T[] {
  return Array.from({ length: items.length }, (_, index) => items[items.length - 1 - index]);
}

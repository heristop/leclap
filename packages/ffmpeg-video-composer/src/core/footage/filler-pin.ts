// Reading and writing the pinned spoken-hesitation cuts of a descriptor (`meta.resolved.fillers`, one record per
// section). Pure: the same shape of helpers as core/captions/transcript-pin.ts.

import type { FillerRecord } from '../../schemas/transcribe.schemas';

type LooseDescriptor = { meta?: unknown };

/** The pinned hesitation-cut records of a descriptor, by section name. */
export function fillerRecords(descriptor: unknown): Record<string, FillerRecord> {
  const fillers = (descriptor as { meta?: { resolved?: { fillers?: unknown } } } | null)?.meta?.resolved?.fillers;

  return fillers && typeof fillers === 'object' ? (fillers as Record<string, FillerRecord>) : {};
}

/** The descriptor with these records pinned (input untouched); the other pins stay. */
export function pinFillers<T extends LooseDescriptor>(descriptor: T, records: Record<string, FillerRecord>): T {
  if (Object.keys(records).length === 0) return descriptor;

  const meta = (descriptor.meta ?? {}) as { resolved?: { fillers?: Record<string, FillerRecord> } };
  const fillers = { ...meta.resolved?.fillers, ...records };

  return { ...descriptor, meta: { ...meta, resolved: { ...meta.resolved, fillers } } };
}

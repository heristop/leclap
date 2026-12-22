import { useEffect, useState } from 'react';
import type * as SectionTimingModule from './section-timing.logic';

// Placing a template's sections on its film runs the engine's own timeline (section-timing.logic.ts), which brings
// the template schemas with it: a chunk of its own, fetched once a film or its source first asks, so the showcase
// paints without it. Both the scene notches and the source's highlight wait for the template's JSON anyway.
type SectionTiming = typeof SectionTimingModule;

let loading: Promise<SectionTiming> | undefined;

const loadSectionTiming = (): Promise<SectionTiming> => {
  loading ??= import('./section-timing.logic');

  return loading;
};

/** The section placement once its chunk has arrived; undefined until then. */
export function useSectionTiming(): SectionTiming | undefined {
  const [timing, setTiming] = useState<SectionTiming>();

  useEffect(() => {
    let current = true;

    // Without the chunk (offline, a stale deploy) the film plays on without notches and the source stays unlit,
    // as it does for a template the engine cannot place.
    loadSectionTiming().then(
      (module) => {
        if (current) setTiming(module);
      },
      () => {}
    );

    return () => {
      current = false;
    };
  }, []);

  return timing;
}

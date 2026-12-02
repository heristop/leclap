import { useEffect, useState } from 'react';

// Where each showcase film cuts, found by scripts/detect-showcase-cuts.ts. One small file for every film, fetched
// the first time a source screen asks and kept for the page's life; it is a public asset, not part of the bundle.
const CUTS_URL = '/videos/showcase/scene-cuts.json';

type Cuts = Record<string, number[] | undefined>;

let loading: Promise<Cuts> | undefined;

function loadCuts(): Promise<Cuts> {
  loading ??= fetch(CUTS_URL)
    .then((response) => (response.ok ? (response.json() as Promise<Cuts>) : {}))
    .catch(() => ({}));

  return loading;
}

const NO_CUTS: readonly number[] = [];

/** The cuts of the film `id` once they have arrived; none before then, and none for a film that has no entry. */
export function useSceneCuts(id: string | undefined): readonly number[] {
  const [loaded, setLoaded] = useState<{ id: string; cuts: readonly number[] }>();

  useEffect(() => {
    if (id === undefined) return () => {};

    let current = true;

    loadCuts().then(
      (all) => {
        if (current) setLoaded({ id, cuts: all[id] ?? NO_CUTS });
      },
      () => {}
    );

    return () => {
      current = false;
    };
  }, [id]);

  if (!loaded || loaded.id !== id) return NO_CUTS;

  return loaded.cuts;
}

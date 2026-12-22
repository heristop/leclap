// Stable per-scene keys for the scene list, so a layout spring can follow each card when scenes move,
// and an edit never remounts the card being typed into. The shared editor ops move section objects by
// identity (reorder, remove) and replace exactly one object on an edit (patch), so a key follows its
// object, and an object replaced in place inherits the key of the one it replaced. Anything else (an
// added scene, a duplicate) gets a fresh key. The web timeline keys by identity the same way.
export interface SceneKeyed<S> {
  sections: readonly S[];
  keys: readonly string[];
}

let minted = 0;
const mint = (): string => `scene-${(minted += 1)}`;

export function carrySceneKeys<S extends { kind: string }>(
  prev: SceneKeyed<S> | undefined,
  sections: readonly S[]
): SceneKeyed<S> {
  if (prev?.sections === sections) return prev;

  if (!prev) return { sections, keys: sections.map(mint) };

  const keyOf = new Map<S, string>();

  for (const [i, section] of prev.sections.entries()) keyOf.set(section, prev.keys[i]);

  const kept = new Set(sections);

  const keys = sections.map((section, i) => {
    const own = keyOf.get(section);

    if (own) return own;

    const inPlace = i < prev.sections.length && !kept.has(prev.sections[i]) && prev.sections[i].kind === section.kind;

    return inPlace ? prev.keys[i] : mint();
  });

  return { sections, keys };
}

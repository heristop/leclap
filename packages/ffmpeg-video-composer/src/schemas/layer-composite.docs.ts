// The prose of the removeBlack flag (layer-composite.schemas.ts), attached by describeSchemaDocs() (schema-docs.ts).

export const LAYER_COMPOSITE_DOCS: Record<string, Record<string, string>> = {
  RemoveBlackSchema: {
    '':
      'For light on black (fire, sparks, light leaks, glows): the layer is screen-blended, so its black adds ' +
      'nothing and its light adds to the picture beneath. Not a key: every non-black pixel brightens the ' +
      'picture (dark smoke or haze lifts it, a dark colour almost vanishes, a light card washes out), so it ' +
      'is wrong for opaque coloured graphics. options.opacity scales the added light. Beside it blend can ' +
      'only be screen or add. Without the blend filter the black is keyed out instead (soft edges keep a ' +
      'dark rim), with a warning.',
  },
};

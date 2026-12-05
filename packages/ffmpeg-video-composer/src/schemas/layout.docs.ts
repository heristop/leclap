// The prose of the split and before/after layouts (layout.schemas.ts); the comparison layout has its own module.
// Attached by describeSchemaDocs() (schema-docs.ts), keyed by schema then path.

export const LAYOUT_DOCS: Record<string, Record<string, string>> = {
  BeforeAfterLayoutSchema: {
    '': 'Before/after: `before` full frame, then a wipe uncovers `after`.',
    before: 'Shown first, full frame.',
    after: 'Revealed by the wipe, full frame.',
    wipe: 'The moving edge revealing `after` over `before`.',
    'wipe.at': 'Seconds from the section start when the wipe begins.',
    'wipe.duration': 'Seconds the wipe takes (default 1).',
    'wipe.direction': 'Way the edge travels: right = from the left edge rightwards (default).',
    'wipe.ease': 'Edge curve (default ease-in-out-cubic).',
    'divider#1': 'A solid line drawn along each pane boundary (or the wipe edge).',
    'divider.color': 'Divider colour (default #FFFFFF).',
    'divider.width': 'Divider thickness in px (default 4).',
  },
  SectionLayoutSchema: {
    '':
      'Several media in one frame, composited over the section background: a split screen, a before/after ' +
      'wipe, a comparison of two captures or a walkthrough of one. color_background, image_background, video ' +
      'and project_video sections only.',
  },
  SplitLayoutSchema: {
    '': 'Split screen: every source cover-fitted into its pane.',
    sources: '2–4 pane sources, left→right or top→bottom.',
    direction: 'horizontal: panes side by side (default); vertical: panes stacked top to bottom.',
    ratio: 'Share of the frame the first pane takes with two panes (default 0.5); more panes split evenly.',
    gap: "Px between panes, showing the section's own background (default 0).",
  },
};

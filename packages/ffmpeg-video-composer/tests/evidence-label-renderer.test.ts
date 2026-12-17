import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { ProjectFileSchema } from '@/schemas/project-file.schemas';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';

// labels.renderer picks what draws the BEFORE / AFTER pill and its chip of the default placement (labels.position
// pane): html (the default) is the html layer of each pane, drawtext is the comparison layout's own label and chip,
// as the shells drew them before the pill became html (#302). Against that older expansion (the evidence baselines
// at the parent of #302), drawtext differs from html in those two things only: each pane of a pane-labelled
// comparison takes its label and chip again, and no before_pill or after_pill layer is left. The house desktop
// draws the label row, which the renderer does not reach.

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');

type Bag = Record<string, any>;
type Shell = 'evidence' | 'evidence-dark' | 'evidence-house';

const SHELLS: Shell[] = ['evidence', 'evidence-dark', 'evidence-house'];

// The content of tests/evidence-shells-unchanged-render.test.ts, which wrote the baselines.
const CONTENT: Bag = {
  ticket: 'SHOP-123',
  summary: 'Add to cart becomes a primary button that opens the cart',
  intro: { headline: 'MAKE ADD TO CART OBVIOUS' },
  outro: { headline: 'REVIEW THE CART DRAWER', subtitle: 'Button contrast first, then focus in the drawer' },
  fps: 5,
  cards: { introDuration: 1, outroDuration: 1 },
  motion: { hold: 0.6 },
  viewports: [
    {
      name: 'desktop',
      width: 640,
      height: 480,
      clipSeconds: 1.2,
      freeze: { at: 0.6 },
      sides: [
        {
          capture: 'before',
          highlight: { x: 40, y: 40, w: 200, h: 100 },
          callout: 'Only the count moves',
          pane: { title: 'A link nobody sees', desc: 'Add to cart is small grey text under the product copy.' },
        },
        {
          capture: 'after',
          highlight: { x: 300, y: 200, w: 220, h: 160 },
          callout: 'The cart opens',
          pane: { title: 'One obvious button', desc: 'A primary button where the eye already is.' },
        },
      ],
    },
  ],
};
const PROJECT: Bag = { name: 'Shop', brand: { icon: 'pictures/logo.png' } };
const MOBILE: Bag = {
  name: 'mobile',
  orientation: 'portrait',
  width: 392,
  height: 850,
  clipSeconds: 1.2,
  freeze: { at: 0.6 },
  sides: [
    {
      capture: 'mobileBefore',
      highlight: { x: 20, y: 300, w: 200, h: 80 },
      callout: 'Hidden',
      pane: { title: 'Below the fold', desc: 'The button sits under the description.' },
    },
    {
      capture: 'mobileAfter',
      highlight: { x: 20, y: 120, w: 300, h: 90 },
      callout: 'In view',
      pane: { title: 'Above the fold', desc: 'The button is the first thing.' },
    },
  ],
};
const CONTENTS: Record<string, Bag> = {
  desktop: CONTENT,
  mixed: { ...CONTENT, viewports: [...CONTENT.viewports, MOBILE] },
  portrait: { ...CONTENT, viewports: [MOBILE] },
};
const CASES = SHELLS.flatMap((shell) => Object.keys(CONTENTS).map((content) => [shell, content] as const));

function kitPartials(): Bag[] {
  return ['evidence-cards', 'evidence-comparison', 'logo-bumper'].map((id) => ({
    id,
    ...(JSON.parse(fs.readFileSync(path.join(kit, 'partials', `${id}.json`), 'utf8')) as Bag),
  }));
}

function expandedShell(shell: Shell, content: string, labels?: Bag): Bag {
  const descriptor = JSON.parse(fs.readFileSync(path.join(kit, 'templates/evidence', `${shell}.json`), 'utf8'));
  const values = labels ? { ...CONTENTS[content], labels } : CONTENTS[content];
  const result = expandSectionsSafe({ ...descriptor, partials: kitPartials() }, values, { project: PROJECT });

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  const { partials: _partials, global, ...rest } = result.data as Bag;
  const { fields: _fields, scopes: _scopes, ...kept } = global as Bag;

  return { ...rest, global: kept };
}

const PANE_LABELS = [
  ['BEFORE', 'Merge base'],
  ['AFTER', 'This branch'],
];
const isPill = (input: Bag) => typeof input.name === 'string' && /^(before|after)_pill$/.test(input.name);
const inputNames = (expanded: Bag): string[] =>
  (expanded.sections as Bag[]).flatMap((section) => ((section.inputs ?? []) as Bag[]).map((input) => input.name));
const comparisons = (expanded: Bag): Bag[] =>
  (expanded.sections as Bag[]).filter((section) => section.layout?.type === 'comparison');

// The html expansion as the drawtext pill draws it: no pill layer, the label and chip back on each pane that had one.
function asDrawtext(html: Bag): Bag {
  const expected = structuredClone(html);

  for (const section of expected.sections as Bag[]) {
    const inputs = (section.inputs ?? []) as Bag[];
    const pilled = inputs.some(isPill);

    if (section.inputs) section.inputs = inputs.filter((input) => !isPill(input));
    if (!pilled) continue;

    // The layout reads the label and chip just before the accent, where the partial puts them.
    section.layout.panes = (section.layout.panes as Bag[]).map((pane, index) => {
      const [label, chip] = PANE_LABELS[index];
      const entries = Object.entries(pane).flatMap(([key, value]) =>
        key === 'accent'
          ? [['label', label] as const, ['chip', chip] as const, [key, value] as const]
          : [[key, value] as const]
      );

      return Object.fromEntries(entries);
    });
  }

  return expected;
}

describe('evidence labels.renderer', () => {
  it.each(CASES)('%s with the %s content: html set expands as html left out', (shell, content) => {
    expect(JSON.stringify(expandedShell(shell, content, { renderer: 'html' }))).toBe(
      JSON.stringify(expandedShell(shell, content))
    );
  });

  it.each(CASES)('%s with the %s content: drawtext expands as the shell did before the html pill', (shell, content) => {
    const html = expandedShell(shell, content);

    expect(JSON.stringify(expandedShell(shell, content, { renderer: 'drawtext' }))).toBe(
      JSON.stringify(asDrawtext(html))
    );
  });

  it('drawtext gives the panes their label and chip and draws no pill layer, in landscape and portrait', () => {
    const expanded = expandedShell('evidence', 'mixed', { renderer: 'drawtext' });
    const panes = comparisons(expanded);

    expect(panes).toHaveLength(2);
    for (const section of panes) {
      expect(section.layout.panes.map((pane: Bag) => [pane.label, pane.chip])).toEqual(PANE_LABELS);
    }
    expect(inputNames(expanded).filter((name) => name.endsWith('_pill'))).toEqual([]);
    // The html default draws the pills instead, in both orientations.
    expect(inputNames(expandedShell('evidence', 'mixed')).filter((name) => name.endsWith('_pill'))).toHaveLength(4);
  });

  it('takes html or drawtext and refuses anything else', () => {
    const issues = (renderer: unknown) => {
      const parsed = ProjectFileSchema.safeParse({ evidence: { labels: { renderer } } });

      return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join('.'));
    };

    expect(issues('html')).toEqual([]);
    expect(issues('drawtext')).toEqual([]);
    expect(issues('canvas')).toEqual(['evidence.labels.renderer']);
    expect(issues(true)).toEqual(['evidence.labels.renderer']);
  });
});

describe('evidence labels.renderer drawtext: what the drawtext pill ignores', () => {
  const template: Bag = {
    global: {
      orientation: 'landscape',
      fields: { ticket: { type: 'text' } },
      scopes: { evidence: { project: 'evidence', defaults: {} } },
    },
    sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
  };
  const viewport = {
    type: 'object',
    properties: { name: { type: 'text' }, orientation: { type: 'text' }, reveal: { type: 'text' } },
  };
  const withViewports: Bag = {
    ...template,
    global: { ...template.global, fields: { ticket: { type: 'text' }, viewports: { type: 'list', items: viewport } } },
  };
  // Without viewports, the template is validated alone; with them, each viewport's placement is resolved.
  const warnings = (evidence: Bag, viewports?: Bag[]) =>
    (
      new BaseTemplateValidator().validateTemplate(viewports ? withViewports : template, {
        fields: viewports ? { ticket: 'T-1', viewports } : { ticket: 'T-1' },
        project: { evidence },
      }).warnings ?? []
    )
      .filter((warning) => warning.code === 'evidence_label_renderer_ignored')
      .map((warning) => warning.path);

  it('advises on a tint badge, a badge radius or a fallback font', () => {
    expect(warnings({ labels: { renderer: 'drawtext', badgeStyle: 'tint' } })).toEqual(['evidence.labels.badgeStyle']);
    expect(warnings({ labels: { renderer: 'drawtext', badgeRadius: 8 } })).toEqual(['evidence.labels.badgeRadius']);
    expect(warnings({ labels: { renderer: 'drawtext' }, theme: { fallbackFont: 'Oswald' } })).toEqual([
      'evidence.theme.fallbackFont',
    ]);
    expect(
      warnings({
        labels: { renderer: 'drawtext', badgeStyle: 'tint', badgeRadius: 0 },
        theme: { fallbackFont: 'Rubik' },
      })
    ).toEqual(['evidence.labels.badgeStyle', 'evidence.labels.badgeRadius', 'evidence.theme.fallbackFont']);
  });

  it('stays quiet with html, or with the drawtext pill as it is', () => {
    expect(warnings({ labels: { badgeStyle: 'tint', badgeRadius: 8 }, theme: { fallbackFont: 'Rubik' } })).toEqual([]);
    expect(warnings({ labels: { renderer: 'html', badgeStyle: 'tint', badgeRadius: 8 } })).toEqual([]);
    expect(warnings({ labels: { renderer: 'drawtext' } })).toEqual([]);
    expect(warnings({ labels: { renderer: 'drawtext', badgeStyle: 'solid', badgeRadius: null } })).toEqual([]);
    expect(warnings({ labels: { renderer: 'drawtext' }, theme: { fallbackFont: null } })).toEqual([]);
  });

  // The renderer reaches the pane pill only: where every viewport draws the row, the column or the caption labels,
  // the html badges take the tint, the radius and the fallback font, and nothing is ignored.
  describe('only where a viewport draws the pane placement', () => {
    const DESKTOP = { name: 'desktop' };
    const PHONE = { name: 'mobile', orientation: 'portrait' };
    const tint = (labels: Bag = {}) => ({ labels: { renderer: 'drawtext', badgeStyle: 'tint', ...labels } });

    it('stays quiet when every viewport draws the row, the caption or the column', () => {
      expect(warnings(tint({ position: 'row' }), [DESKTOP])).toEqual([]);
      expect(warnings(tint({ position: 'row' }))).toEqual([]);
      expect(warnings(tint({ position: 'caption' }), [DESKTOP])).toEqual([]);
      expect(warnings(tint({ position: { portrait: 'column' } }), [PHONE])).toEqual([]);
      expect(warnings(tint({ position: { landscape: 'row', portrait: 'column' } }), [DESKTOP, PHONE])).toEqual([]);
    });

    it('advises when one viewport in use resolves to pane', () => {
      expect(warnings(tint({ position: { landscape: 'row', portrait: 'pane' } }), [DESKTOP, PHONE])).toEqual([
        'evidence.labels.badgeStyle',
      ]);
      expect(warnings(tint({ position: { landscape: 'row', portrait: 'pane' } }), [PHONE])).toEqual([
        'evidence.labels.badgeStyle',
      ]);
      // A scalar row has no portrait form: the phone keeps the pane pill.
      expect(warnings(tint({ position: 'row' }), [DESKTOP, PHONE])).toEqual(['evidence.labels.badgeStyle']);
      // A wipe labels both sides with the pane pills whatever the position says.
      expect(warnings(tint({ position: 'row' }), [{ ...DESKTOP, reveal: 'wipe' }])).toEqual([
        'evidence.labels.badgeStyle',
      ]);
    });

    it('advises with the default position', () => {
      expect(warnings(tint(), [DESKTOP])).toEqual(['evidence.labels.badgeStyle']);
      expect(warnings(tint(), [PHONE])).toEqual(['evidence.labels.badgeStyle']);
      expect(warnings(tint())).toEqual(['evidence.labels.badgeStyle']);
    });
  });
});

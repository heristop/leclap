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

  it('stays quiet on a look the template defaults to, not the config', () => {
    const tinted: Bag = {
      ...template,
      global: {
        ...template.global,
        scopes: { evidence: { project: 'evidence', defaults: { labels: { badgeStyle: 'tint', badgeFill: 0.1 } } } },
      },
    };
    const found = new BaseTemplateValidator()
      .validateTemplate(tinted, {
        fields: { ticket: 'T-1' },
        project: { evidence: { labels: { renderer: 'drawtext' } } },
      })
      .warnings?.filter((warning) => warning.code === 'evidence_label_renderer_ignored');

    expect(found ?? []).toEqual([]);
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

    it('advises on each badge override, where the pane pill draws only', () => {
      const OVERRIDES: Bag = {
        badgeFill: 0.16,
        badgeBorder: 0,
        badgeBorderOpacity: 0.5,
        badgeDot: false,
        badgeText: '#123456',
        badgePadding: 0,
        badgeCase: 'none',
        badgeTracking: 0,
      };
      const paths = Object.keys(OVERRIDES).map((key) => `evidence.labels.${key}`);
      const given = (labels: Bag = {}) => ({ labels: { renderer: 'drawtext', ...OVERRIDES, ...labels } });

      expect(warnings(given(), [DESKTOP])).toEqual(paths);
      expect(warnings(given(), [PHONE])).toEqual(paths);
      expect(warnings(given({ position: 'row' }), [DESKTOP, PHONE])).toEqual(paths);
      expect(warnings(given({ position: 'row' }), [DESKTOP])).toEqual([]);
      expect(warnings(given({ position: { portrait: 'column' } }), [PHONE])).toEqual([]);
      expect(warnings({ labels: { ...OVERRIDES } }, [DESKTOP])).toEqual([]);
    });

    it('advises with the default position', () => {
      expect(warnings(tint(), [DESKTOP])).toEqual(['evidence.labels.badgeStyle']);
      expect(warnings(tint(), [PHONE])).toEqual(['evidence.labels.badgeStyle']);
      expect(warnings(tint())).toEqual(['evidence.labels.badgeStyle']);
    });
  });
});

// The evidence shells draw the html pills (the pane pill, the row and column badges, the intro legend) as the tint
// pill by default: the accent at 8 % behind the label, a 1 px hairline at 22 %, a dot. labels.badgeStyle solid
// keeps the square accent block, and each badge override reaches the css of every pill.
describe('evidence labels: the tint pill by default, and its overrides', () => {
  const htmlLayers = (expanded: Bag): Bag[] =>
    (expanded.sections as Bag[]).flatMap((section) =>
      ((section.inputs ?? []) as Bag[]).filter((input) => input.type === 'html')
    );
  const pills = (expanded: Bag): Bag[] => htmlLayers(expanded).filter(isPill);
  const legend = (expanded: Bag): Bag[] =>
    htmlLayers(expanded).filter((input) => String(input.html).includes('class="badge before'));
  const rowBadges = (expanded: Bag): Bag[] =>
    htmlLayers(expanded).filter((input) => /^before_(row|column)/.test(String(input.name)));
  const TINT = '<i class="bf db"></i><i class="bo db"></i><i class="dot db"></i><span class="bt">BEFORE</span>';

  it.each(SHELLS)('%s draws the tint pane pill and legend by default', (shell) => {
    const expanded = expandedShell(shell, 'mixed');
    const drawn = [...pills(expanded), ...legend(expanded)];

    expect(drawn.length).toBeGreaterThan(0);
    for (const layer of drawn.filter((input) => String(input.html).includes('BEFORE'))) {
      expect(layer.html).toContain(TINT);
      expect(layer.css).toContain('opacity: 0.08');
      expect(layer.css).toContain('border-width: 1px; border-style: solid; opacity: 0.22');
    }
  });

  it('draws the tint badge on the house label row by default', () => {
    const [row] = rowBadges(expandedShell('evidence-house', 'desktop'));

    expect(row.html).toContain(TINT);
  });

  it.each(SHELLS)('%s with badgeStyle solid keeps the square accent block', (shell) => {
    const expanded = expandedShell(shell, 'mixed', { badgeStyle: 'solid' });

    for (const layer of [...pills(expanded), ...legend(expanded), ...rowBadges(expanded)]) {
      expect(layer.html).not.toContain('class="bf');
      expect(layer.css).not.toContain('opacity: 0.08');
    }
    expect(pills(expanded).find((layer) => layer.name === 'before_pill')?.html).toBe(
      '<div class="pl"><span class="b before">BEFORE</span><span class="ch">Merge base</span></div>'
    );
  });

  it.each(SHELLS)('%s hands each override to the pane pill, the row badge and the legend', (shell) => {
    const labels = {
      badgeFill: 0.16,
      badgeBorder: 2,
      badgeBorderOpacity: 0.4,
      badgeDot: false,
      badgeText: '#123456',
      badgePadding: 20,
      badgeCase: 'none',
      badgeTracking: 0.12,
    };
    const expanded = expandedShell(shell, 'mixed', labels);
    const pill = pills(expanded).find((layer) => layer.name === 'before_pill') as Bag;
    const [card] = legend(expanded);
    const css = `${pill.css}${card.css}`;

    for (const part of [
      '.bf { opacity: 0.16 }',
      '.bo { border-width: 2px }',
      '.bo { opacity: 0.4 }',
      '.dot { display: none }',
      'color: #123456',
      'padding-left: 20px; padding-right: 20px',
      'text-transform: none',
      'letter-spacing: 0.12em',
    ]) {
      expect(pill.css, part).toContain(part);
      expect(card.css, part).toContain(part);
    }
    expect(css).not.toContain('@0');
  });

  it('refuses each override out of its bounds', () => {
    const issues = (labels: Bag) => {
      const parsed = ProjectFileSchema.safeParse({ evidence: { labels } });

      return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join('.'));
    };
    const fine: Bag = {
      badgeFill: 0.16,
      badgeBorder: 3,
      badgeBorderOpacity: 1,
      badgeDot: false,
      badgeText: '$color.fg',
      badgePadding: 32,
      badgeCase: 'upper',
      badgeTracking: 0.3,
    };

    expect(issues(fine)).toEqual([]);
    expect(
      issues({ ...fine, badgeFill: 0, badgeBorder: 0, badgePadding: 0, badgeTracking: 0, badgeText: '#a1B2c3' })
    ).toEqual([]);
    expect(issues({ badgeCase: 'none' })).toEqual([]);
    for (const [key, value] of [
      ['badgeFill', 1.2],
      ['badgeFill', -0.1],
      ['badgeBorder', 4],
      ['badgeBorderOpacity', 2],
      ['badgeDot', 'yes'],
      ['badgeText', '#12345'],
      ['badgeText', '#123456@0.5'],
      ['badgeText', 'red; x: y'],
      ['badgePadding', 40],
      ['badgeCase', 'lower'],
      ['badgeTracking', 0.5],
    ] as const) {
      expect(issues({ [key]: value }), `${key} ${String(value)}`).toEqual([`evidence.labels.${key}`]);
    }
  });
});

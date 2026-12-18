import type { ScopeRuleFinding } from '../core/scopes';

// Part of evidenceScopeRule (schemas/evidence-rules.ts), Node only: the `sections` of an evidence content. Each
// entry lands at an anchor, `intro` (after the intro card), a viewport name (after that viewport) or `end` (after
// the last viewport, the default), and is one house card (`card`) or one template section (`section`). The shells
// place an entry by comparing its anchor with each name in turn, so an anchor that names nothing would drop the
// entry unseen, and a viewport named `intro` or `end` would take the entries of that keyword twice.

const KEYWORDS = ['intro', 'end'];

type Bag = Record<string, unknown>;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function listAt(values: unknown, key: string): unknown[] {
  const list = isBag(values) ? values[key] : undefined;

  return Array.isArray(list) ? list : [];
}

function namesOf(viewports: unknown[]): string[] {
  return viewports.flatMap((viewport) =>
    isBag(viewport) && typeof viewport.name === 'string' && viewport.name !== '' ? [viewport.name] : []
  );
}

function anchorFinding(entry: Bag, index: number, names: string[]): ScopeRuleFinding[] {
  const at = entry.at;

  if (at === undefined || (typeof at === 'string' && [...KEYWORDS, ...names].includes(at))) return [];

  const anchors = ['intro', ...names, 'end'].map((name) => JSON.stringify(name));
  const listed = `${anchors.slice(0, -1).join(', ')} or ${anchors.at(-1)}`;

  return [
    {
      path: `sections[${index}].at`,
      code: 'evidence_section_anchor_unknown',
      message: `sections[${index}].at ${JSON.stringify(at)} names no viewport of this video, so the entry would be dropped`,
      hint: `Set at to ${listed}.`,
      severity: 'error',
    },
  ];
}

function entryFinding(entry: Bag, index: number): ScopeRuleFinding[] {
  const kinds = ['card', 'section'].filter((key) => entry[key] !== undefined && entry[key] !== null);

  if (kinds.length === 1) return [];

  return [
    {
      path: `sections[${index}]`,
      code: 'evidence_section_entry',
      message:
        kinds.length === 0
          ? `sections[${index}] gives neither a card nor a section`
          : `sections[${index}] gives both a card and a section`,
      hint: 'Give one entry per insert: a card ({ title, points or body }) or a section (any template section).',
      severity: 'error',
    },
  ];
}

// The card frame holds a title and three points, or one point and a body: a body takes the room of two points.
function fullCardFinding(entry: Bag, index: number): ScopeRuleFinding[] {
  const card = entry.card;
  const points = isBag(card) && Array.isArray(card.points) ? card.points.length : 0;
  const body = isBag(card) && typeof card.body === 'string' && card.body.trim() !== '';

  if (!body || points < 2) return [];

  return [
    {
      path: `sections[${index}].card`,
      code: 'evidence_section_card_full',
      message: `sections[${index}].card has ${points} points and a body: its frame holds one point with a body`,
      hint: 'Keep one point with the body, or move the body into a card of its own.',
      severity: 'error',
    },
  ];
}

function ambiguousFindings(viewports: unknown[]): ScopeRuleFinding[] {
  return viewports.flatMap((viewport, index) =>
    isBag(viewport) && typeof viewport.name === 'string' && KEYWORDS.includes(viewport.name)
      ? [
          {
            path: `viewports[${index}].name`,
            code: 'evidence_section_anchor_ambiguous',
            message: `viewport ${JSON.stringify(viewport.name)} is named like the ${JSON.stringify(viewport.name)} anchor of sections, which would place its entries twice`,
            hint: 'Rename the viewport.',
            severity: 'error' as const,
          },
        ]
      : []
  );
}

/** The findings of the content's `sections`: an unknown anchor, an entry that is not one card or one section. */
export function sectionFindings(values: unknown): ScopeRuleFinding[] {
  const sections = listAt(values, 'sections');

  if (sections.length === 0) return [];

  const viewports = listAt(values, 'viewports');
  const names = namesOf(viewports);
  const entries = sections.flatMap((entry, index) =>
    isBag(entry)
      ? [...entryFinding(entry, index), ...anchorFinding(entry, index, names), ...fullCardFinding(entry, index)]
      : []
  );

  return [...entries, ...ambiguousFindings(viewports)];
}

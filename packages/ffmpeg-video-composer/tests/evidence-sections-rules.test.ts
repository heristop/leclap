import { describe, expect, it } from 'vitest';
import '@/schemas/project-file.schemas';
import { evidenceScopeRule } from '@/schemas/evidence-rules';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';

// The `sections` of an evidence content: each entry lands at an anchor (`intro`, a viewport name, `end`) and is one
// card or one section. An anchor that names no viewport, or an entry that is both or neither, is refused at its
// place in the content.

const template = { global: { orientation: 'landscape' } };
const viewports = [{ name: 'desktop' }, { name: 'mobile' }];
const CARD = { title: 'Context', points: ['Why'] };
const SECTION = { name: 'still', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } };

const found = (sections: object[], views: object[] = viewports) =>
  evidenceScopeRule({}, {}, template, { viewports: views, sections }).map(
    (finding) => `${finding.severity} ${finding.code} ${finding.path}`
  );

describe('evidence rules: the sections of the content', () => {
  it('accepts intro, end, a viewport name and no anchor at all', () => {
    expect(
      found([
        { at: 'intro', card: CARD },
        { at: 'mobile', section: SECTION },
        { at: 'end', card: CARD },
        { card: CARD },
      ])
    ).toEqual([]);
  });

  it('refuses an anchor that names no viewport, and says which anchors there are', () => {
    const [finding] = evidenceScopeRule({}, {}, template, { viewports, sections: [{ at: 'tablet', card: CARD }] });

    expect(finding).toMatchObject({
      severity: 'error',
      code: 'evidence_section_anchor_unknown',
      path: 'sections[0].at',
      root: 'content',
    });
    expect(finding.message).toContain('"tablet"');
    expect(finding.hint).toContain('"intro", "desktop", "mobile" or "end"');
  });

  it('refuses an entry that is both a card and a section, or neither', () => {
    expect(found([{ at: 'end', card: CARD, section: SECTION }, { at: 'intro' }])).toEqual([
      'error evidence_section_entry sections[0]',
      'error evidence_section_entry sections[1]',
    ]);
  });

  it('refuses a card with a body and more than one point, which its frame cannot hold', () => {
    const full = { title: 'Full', points: ['a', 'b'], body: 'More' };

    expect(
      found([{ card: full }, { card: { ...full, points: ['a'] } }, { card: { ...full, body: undefined } }])
    ).toEqual(['error evidence_section_card_full sections[0].card']);
  });

  it('refuses a viewport named like an anchor keyword, which a section could not tell apart', () => {
    expect(found([{ card: CARD }], [{ name: 'end' }])).toEqual([
      'error evidence_section_anchor_ambiguous viewports[0].name',
    ]);
    expect(found([], [{ name: 'end' }])).toEqual([]);
  });

  it('reports the finding at the content path through validation', () => {
    const shell = {
      global: {
        orientation: 'landscape',
        fields: {
          viewports: { type: 'list', items: { type: 'object', properties: { name: { type: 'text' } } } },
          sections: {
            type: 'list',
            items: {
              type: 'object',
              properties: {
                at: { type: 'text' },
                card: { type: 'object', properties: { title: { type: 'text' } } },
              },
            },
          },
        },
        scopes: { evidence: { project: 'evidence', defaults: {} } },
      },
      sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
    };
    const errors = new BaseTemplateValidator().validateTemplate(shell, {
      fields: { viewports, sections: [{ at: 'tablet', card: { title: 'x' } }] },
    }).errors;

    expect((errors ?? []).map((error) => `${error.code} ${error.path}`)).toContain(
      'evidence_section_anchor_unknown sections[0].at'
    );
  });
});

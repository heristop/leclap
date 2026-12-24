import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveFields } from '@/core/fields';
import '@/schemas/project-file.schemas';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';
import { evidenceScopeRule } from '@/schemas/evidence-rules';
import { CAPTION_FADE } from '@/schemas/evidence-mode-rules';
import { labelPositionFor } from '@/schemas/evidence-slate.schemas';

// The label row draws only on landscape captures in a landscape layout: a portrait viewport, or
// layout.orientation other than landscape, keeps the pane labels, the title lines and the callout pill. A key
// the row does not use is refused only when no viewport of the video renders in pane mode.

const desktop = { name: 'desktop' };
const mobile = { name: 'mobile', orientation: 'portrait' };
const template = { global: { orientation: 'landscape' } };

function codes(merged: object, given: object, viewports?: object[]): string[] {
  const values = viewports === undefined ? {} : { viewports };

  return evidenceScopeRule(merged, given, template, values).map(
    (found) => `${found.severity} ${found.code} ${found.path}`
  );
}

describe('evidence rules: keys the label row ignores', () => {
  const row = { labels: { position: 'row' } };

  it('accepts them when a portrait viewport renders in pane mode', () => {
    expect(codes(row, { text: { titleLines: 3 } }, [mobile])).toEqual([]);
    expect(codes(row, { text: { titleLines: 2 } }, [desktop, mobile])).toEqual([]);
  });

  it('accepts them when the layout is not landscape, so no viewport draws the row', () => {
    const portraitLayout = { ...row, layout: { orientation: 'portrait' } };

    expect(codes(portraitLayout, { callout: { radius: 10 } }, [desktop])).toEqual([]);
  });

  it('refuses them when every viewport draws the row', () => {
    expect(codes(row, { callout: { radius: 10 } }, [desktop, { name: 'wide', orientation: 'landscape' }])).toEqual([
      'error scope_ignored_key callout.radius',
    ]);
  });

  it('only advises when the viewports are not known yet', () => {
    expect(codes(row, { text: { titleLeading: 30 } })).toEqual(['warn scope_ignored_key text.titleLeading']);
  });
});

describe('evidence rules: the label row and its own keys', () => {
  it('advises that layout.orientation auto keeps the pane labels, so the row never draws', () => {
    expect(codes({ labels: { position: 'row' }, layout: { orientation: 'auto' } }, {}, [desktop])).toEqual([
      'warn evidence_row_layout layout.orientation',
    ]);
  });

  it('advises on a row-only key when no viewport draws the row', () => {
    const given = { labels: { badgeWidth: 114, weight: 700 }, callout: { markSize: 14, markStroke: 3 } };

    expect(codes({}, given, [desktop])).toEqual([
      'warn scope_ignored_key labels.badgeWidth',
      'warn scope_ignored_key labels.weight',
      'warn scope_ignored_key callout.markSize',
      'warn scope_ignored_key callout.markStroke',
    ]);
    expect(codes({ labels: { position: 'row' } }, given, [desktop])).toEqual([]);
    expect(codes({ labels: { position: 'row' } }, given, [mobile])).toEqual([
      'warn scope_ignored_key labels.badgeWidth',
      'warn scope_ignored_key labels.weight',
      'warn scope_ignored_key callout.markSize',
      'warn scope_ignored_key callout.markStroke',
    ]);
  });
});

describe('evidence rules: a weight the family has no face for', () => {
  const ubuntu = {
    fonts: [
      { family: 'Ubuntu', src: 'Ubuntu-Regular.ttf', weight: 400 },
      { family: 'Ubuntu', src: 'Ubuntu-Bold.ttf', weight: 700 },
    ],
    theme: { displayFont: 'Ubuntu', bodyFont: 'Ubuntu' },
  };

  it('advises which face draws a weight the declared family lacks (CSS fallback)', () => {
    const given = { cards: { headlineWeight: 500, summaryWeight: 600 }, text: { titleWeight: 700 } };

    expect(evidenceScopeRule({ ...ubuntu, ...given }, given, template, {}).map((f) => f.message)).toEqual([
      'cards.headlineWeight 500: Ubuntu has no 500 face; its 400 face draws it',
      'cards.summaryWeight 600: Ubuntu has no 600 face; its 700 face draws it',
    ]);
  });

  it('leaves a family the project does not declare to the bundled faces', () => {
    const given = { cards: { headlineWeight: 500 } };

    expect(evidenceScopeRule(given, given, template, {})).toEqual([]);
  });
});

describe('evidence rules: a logo beat with no intro', () => {
  it('advises that the beat and its sound go with the intro card', () => {
    const merged = { cards: { intro: false, logoBeat: { media: 'brand/logo.gif', audio: 'brand/jingle.m4a' } } };

    expect(codes(merged, merged, [desktop])).toEqual(['warn evidence_logo_beat_unused cards.logoBeat']);
    expect(codes({ cards: { logoBeat: { media: 'brand/logo.gif' } } }, {}, [desktop])).toEqual([]);
  });
});

describe('evidence rules: the music bed', () => {
  it('refuses a true the host did not turn into a track, rather than play no music in silence', () => {
    expect(codes({ music: true }, { music: true })).toEqual(['error evidence_music_unresolved music']);
  });

  it('advises a bed that names neither a file nor a track, and takes either one', () => {
    expect(codes({ music: { volume: 0.2 } }, { music: { volume: 0.2 } })).toEqual([
      'warn evidence_music_unnamed music',
    ]);
    expect(codes({ music: { track: 'lofi-chill' } }, { music: { track: 'lofi-chill' } })).toEqual([]);
    expect(codes({ music: { src: 'bed.mp3' } }, { music: { src: 'bed.mp3' } })).toEqual([]);
    expect(codes({ music: { volume: 0.12 } }, {})).toEqual([]);
    expect(codes({ music: false }, { music: false })).toEqual([]);
  });
});

// The copy column (`labels.position: column`) draws beside portrait panes only: a landscape viewport, or a
// landscape layout, keeps the pane labels there.
describe('evidence rules: the copy column', () => {
  const column = { labels: { position: 'column' } };

  it('refuses a key the column ignores when every viewport draws the column, advises when none is known', () => {
    expect(codes(column, { callout: { radius: 10 }, labels: { chipSize: 18 } }, [mobile])).toEqual([
      'error scope_ignored_key labels.chipSize',
      'error scope_ignored_key callout.radius',
    ]);
    expect(codes(column, { callout: { lines: 2 } })).toEqual(['warn scope_ignored_key callout.lines']);
  });

  it('accepts it when a landscape viewport or a landscape layout keeps the pane labels', () => {
    expect(codes(column, { callout: { radius: 10 } }, [desktop, mobile])).toEqual([]);
    expect(codes({ ...column, layout: { orientation: 'landscape' } }, { callout: { radius: 10 } }, [mobile])).toEqual([
      'warn evidence_column_layout labels.position',
    ]);
  });

  it('reads the badge width and weight and the callout square, which the label row reads too', () => {
    const given = { labels: { badgeWidth: 96, weight: 700 }, callout: { markSize: 12, markStroke: 6 } };

    expect(codes(column, given, [mobile])).toEqual([]);
    expect(codes(column, given, [desktop])).toEqual([
      'warn evidence_column_unused labels.position',
      'warn scope_ignored_key labels.badgeWidth',
      'warn scope_ignored_key labels.weight',
      'warn scope_ignored_key callout.markSize',
      'warn scope_ignored_key callout.markStroke',
    ]);
  });
});

describe('evidence rules: labels.columnSide', () => {
  const side = { labels: { columnSide: 'right' } };
  const both = { labels: { position: { landscape: 'row', portrait: 'column' }, columnSide: 'right' } };

  it('is read where a portrait viewport draws the column', () => {
    expect(codes(both, side, [desktop, mobile])).toEqual([]);
    expect(codes({ labels: { position: 'column', columnSide: 'right' } }, side, [mobile])).toEqual([]);
  });

  it('is refused when no viewport draws the column, advised while the viewports are unknown', () => {
    expect(codes({ labels: { position: 'row', columnSide: 'right' } }, side, [desktop, mobile])).toEqual([
      'error scope_ignored_key labels.columnSide',
    ]);
    expect(codes(both, side, [desktop])).toEqual([
      'warn evidence_column_unused labels.position',
      'error scope_ignored_key labels.columnSide',
    ]);
    // A layout forced landscape has one cause, named once by evidence_column_layout.
    expect(codes({ ...both, layout: { orientation: 'landscape' } }, side, [mobile])).toEqual([
      'warn evidence_column_layout labels.position.portrait',
    ]);
    expect(codes({ labels: { position: 'row', columnSide: 'right' } }, side)).toEqual([
      'warn scope_ignored_key labels.columnSide',
    ]);
  });

  it('refuses a column the padding and the gap leave too narrow, naming the phone and the keys', () => {
    const tight = { ...both, layout: { padding: 64, gap: 150 } };
    const [found] = evidenceScopeRule(tight, tight, template, { viewports: [desktop, mobile] });

    expect(codes(tight, tight, [desktop, mobile])).toEqual(['error evidence_column_too_small labels.columnSide']);
    expect(found.message).toContain('"mobile"');
    expect(found.hint).toContain('layout.padding');
    expect(found.hint).toContain('layout.gap');
    expect(codes({ ...both, layout: { padding: 32, gap: 32 } }, side, [desktop, mobile])).toEqual([]);
    expect(codes({ ...both, layout: { padding: 0, gap: 0 } }, side, [mobile])).toEqual([]);
  });

  it('measures the column against the phone the portrait layout gives, not the default pane', () => {
    const phone = { ...mobile, width: 360, height: 780 };
    const wide = (layout: object) => codes({ ...both, layout }, side, [desktop, phone]);

    // A 288 px pane leaves 104 px at gap 200; the 252 px phone of top 120 / bottom 54 leaves 140.
    expect(wide({ gap: 200 })).toEqual(['error evidence_column_too_small labels.columnSide']);
    expect(wide({ gap: 200, portrait: { top: 120, bottom: 54 } })).toEqual([]);
    expect(wide({ gap: 32, portrait: { gap: 200 } })).toEqual(['error evidence_column_too_small labels.columnSide']);
    expect(wide({ gap: 200, portrait: { gap: 32 } })).toEqual([]);
    expect(wide({ padding: 200, portrait: { padding: 0 } })).toEqual([]);
  });

  it('refuses layout.portrait top or bottom with the outer columns, which do not follow the resized phone', () => {
    const outer = { labels: { position: { portrait: 'column' } }, layout: { portrait: { top: 120 } } };
    const [found] = evidenceScopeRule(outer, outer, template, { viewports: [mobile] });

    expect(codes(outer, outer, [mobile])).toEqual(['error evidence_portrait_needs_right_column layout.portrait']);
    expect(found.hint).toBe('Use labels.columnSide: right with layout.portrait.top/bottom.');
    expect(codes({ ...outer, layout: { portrait: { bottom: 54 } } }, outer, [mobile])).toHaveLength(1);
    expect(codes({ ...outer, layout: { portrait: { ring: 4 } } }, outer, [mobile])).toEqual([]);
    expect(codes({ ...outer, labels: { ...outer.labels, columnSide: 'right' } }, outer, [mobile])).toEqual([]);
  });

  it('says nothing about a columnSide the author left out', () => {
    expect(codes({ labels: { position: 'row' } }, {}, [desktop])).toEqual([]);
  });
});

describe('evidence rules: the player look with the plain bar', () => {
  it('advises that poster.player draws only with poster.style player', () => {
    const given = { poster: { player: { accent: '#0970e6', arrow: true } } };

    expect(codes({ poster: { style: 'bar', ...given.poster } }, given, [desktop])).toEqual([
      'warn scope_ignored_key poster.player',
    ]);
    expect(codes({ poster: { style: 'player', ...given.poster } }, given, [desktop])).toEqual([]);
  });
});

describe('evidence rules: lineage C', () => {
  it('refuses an outro subtitle longer than outro.subtitleLength, 90 by default', () => {
    expect(codes({ outro: { subtitle: 'A'.repeat(91) } }, {})).toEqual(['error evidence_copy_too_long outro.subtitle']);
    expect(codes({ cards: { style: 'slate' }, outro: { subtitle: 'A'.repeat(155), subtitleLength: 200 } }, {})).toEqual(
      []
    );
    expect(codes({ outro: { subtitle: 'A'.repeat(90) } }, {})).toEqual([]);
  });

  it('advises that the slate keys draw with slate cards only', () => {
    const given = {
      cards: { slates: true, marker: '#f7bfad', footer: 'Recorded', tag: 'site', wordmarkAccent: 'Todo' },
    };

    expect(codes({ cards: { style: 'card' } }, given)).toEqual([
      'warn scope_ignored_key cards.slates',
      'warn scope_ignored_key cards.marker',
      'warn scope_ignored_key cards.footer',
      'warn scope_ignored_key cards.tag',
      'warn scope_ignored_key cards.wordmarkAccent',
    ]);
    expect(codes({ cards: { style: 'slate' } }, given)).toEqual([]);
  });

  it('advises when a title slate has no viewport title to show', () => {
    const merged = { cards: { style: 'slate', slates: true } };

    expect(codes(merged, {}, [desktop, { name: 'mobile', title: 'Mobile' }])).toEqual([
      'warn evidence_slate_untitled viewports[0].title',
    ]);
  });

  it('advises when a zoom or spotlight on the highlights meets a side with no highlight', () => {
    const merged = { motion: { zoom: { target: 'highlight' }, spotlight: { target: 'highlight' } } };
    const lit = {
      name: 'lit',
      sides: [
        { pane: { title: 'a' }, highlight: { x: 0, y: 0, w: 1, h: 1 } },
        { pane: { title: 'b' }, highlight: { x: 0, y: 0, w: 1, h: 1 } },
      ],
    };
    const half = {
      name: 'half',
      sides: [{ pane: { title: 'a' }, highlight: { x: 0, y: 0, w: 1, h: 1 } }, { pane: { title: 'b' } }],
    };

    expect(codes(merged, {}, [lit])).toEqual([]);
    expect(codes(merged, {}, [half])).toEqual(['warn evidence_highlight_missing viewports[0].sides']);
  });
});

describe('evidence rules: keys the caption labels read', () => {
  it('gives no advisory for the badge weight, the row gap and the description gap of the captions', () => {
    const caption = { labels: { position: 'caption' }, layout: { orientation: 'landscape' } };
    const given = { labels: { weight: 700, gap: 18, badgeWidth: 90 }, text: { descGap: 21 } };

    expect(codes(caption, given, [desktop])).toEqual(['warn scope_ignored_key labels.badgeWidth']);
  });
});

describe('evidence rules: a long outro subtitle outside slate cards', () => {
  it('advises that only slate cards wrap a subtitle past one line', () => {
    expect(
      codes({ cards: { style: 'card' }, outro: { subtitleLength: 200 } }, { outro: { subtitleLength: 200 } })
    ).toEqual(['warn evidence_subtitle_one_line outro.subtitleLength']);
    expect(
      codes({ cards: { style: 'slate' }, outro: { subtitleLength: 200 } }, { outro: { subtitleLength: 200 } })
    ).toEqual([]);
    expect(
      codes({ cards: { style: 'card' }, outro: { subtitleLength: 90 } }, { outro: { subtitleLength: 90 } })
    ).toEqual([]);
  });
});

// `labels.position` per orientation: `{ landscape, portrait }` picks the layout each viewport draws; a scalar keeps
// its meaning, drawn only by the orientation that can draw it.
describe('evidence rules: the label position per orientation', () => {
  it.each([
    [{ landscape: 'row', portrait: 'column' }, 'landscape', 'row'],
    [{ landscape: 'row', portrait: 'column' }, 'portrait', 'column'],
    [{ landscape: 'row' }, 'portrait', 'pane'],
    ['row', 'portrait', 'pane'],
    ['column', 'landscape', 'pane'],
    ['caption', 'landscape', 'caption'],
    [undefined, 'portrait', 'pane'],
  ] as const)('labelPositionFor(%j, %s) is %s', (position, orientation, expected) => {
    expect(labelPositionFor(position, orientation)).toBe(expected);
  });

  it('reads the row-only and column keys per viewport', () => {
    const both = { labels: { position: { landscape: 'row', portrait: 'column' }, gap: 16, badgeWidth: 96 } };
    const found = codes(both, both, [desktop, mobile]);

    expect(found.filter((code) => code.includes('scope_ignored_key'))).toEqual([]);
    expect(found.join(' ')).not.toContain('evidence_column_unused');
  });

  it('reports a key both the row and the column ignore once, as the row refusal', () => {
    const both = { labels: { position: { landscape: 'row', portrait: 'column' } } };

    expect(codes(both, { callout: { radius: 10 } }, [desktop, mobile])).toEqual([
      'error scope_ignored_key callout.radius',
    ]);
  });

  it('reads a position switched off (null) as the pane labels', () => {
    expect(codes({ labels: { position: null } }, { callout: { radius: 10 } }, [desktop, mobile])).toEqual([]);
  });

  it('advises that a landscape layout keeps the pane labels on a phone set to the column, naming it', () => {
    const forced = {
      labels: { position: { landscape: 'row', portrait: 'column' } },
      layout: { orientation: 'landscape' },
    };
    const [found] = evidenceScopeRule(forced, forced, template, { viewports: [desktop, mobile] });

    expect(codes(forced, forced, [desktop, mobile])).toEqual(['warn evidence_column_layout labels.position.portrait']);
    expect(found.message).toContain('"mobile"');
    expect(found.hint).toBe('Remove layout.orientation, or set labels.position for landscape.');
    expect(codes(forced, forced, [desktop])).toEqual([]);
    expect(codes({ labels: forced.labels }, {}, [desktop, mobile])).toEqual([]);
  });

  it('keeps the row layout advisory for the landscape key', () => {
    const merged = { labels: { position: { landscape: 'row' } }, layout: { orientation: 'auto' } };

    expect(codes(merged, {}, [desktop])).toEqual(['warn evidence_row_layout layout.orientation']);
  });
});

describe('evidence rules: viewport mode and its sides', () => {
  const bare = (name: string) => ({ capture: `raw/${name}.webm` });
  const capture = (name: string) => ({ ...bare(name), pane: { title: name } });
  const rule = (viewports: object[]) =>
    evidenceScopeRule({}, {}, template, { viewports }).map((found) => `${found.severity} ${found.code} ${found.path}`);

  it('refuses a compare viewport with one capture and says how to fix it', () => {
    const found = evidenceScopeRule({}, {}, template, { viewports: [{ name: 'desktop', sides: [capture('a')] }] });

    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      severity: 'error',
      code: 'evidence_mode_sides',
      path: 'viewports[0].sides',
      message: 'viewport "desktop" compares two captures but has one',
      hint: 'Add the before capture first, or set "mode": "walkthrough" to explain this one capture',
    });
  });

  it('asks a compared side for a pane title but not a walkthrough side', () => {
    const missing = rule([{ name: 'desktop', sides: [capture('a'), bare('b')] }]);

    expect(missing).toEqual(['error evidence_pane_title viewports[0].sides[1].pane.title']);
    expect(rule([{ name: 'desktop', sides: [capture('a'), capture('b')] }])).toEqual([]);
    expect(rule([{ name: 'tour', mode: 'walkthrough', sides: [bare('a')] }])).toEqual([]);
  });

  it('reads the pane title as its text field does: blank text is missing, a number is a title', () => {
    const blank = { ...bare('b'), pane: { title: '  ' } };
    const numbered = { ...bare('b'), pane: { title: 2024 } };

    expect(rule([{ name: 'desktop', sides: [capture('a'), blank] }])).toEqual([
      'error evidence_pane_title viewports[0].sides[1].pane.title',
    ]);
    expect(rule([{ name: 'desktop', sides: [capture('a'), numbered] }])).toEqual([]);
  });

  it('refuses a walkthrough viewport with two captures', () => {
    const found = evidenceScopeRule({}, {}, template, {
      viewports: [{ name: 'tour', mode: 'walkthrough', sides: [capture('a'), capture('b')] }],
    });

    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      severity: 'error',
      code: 'evidence_mode_sides',
      path: 'viewports[0].sides',
      message: 'viewport "tour" is a walkthrough of one capture but has two',
      hint: 'Keep only the capture to explain, or set "mode": "compare"',
    });
  });

  it('accepts a walkthrough of one capture and a compare of two', () => {
    expect(rule([{ name: 'tour', mode: 'walkthrough', sides: [capture('a')] }])).toEqual([]);
    expect(rule([{ name: 'desktop', sides: [capture('a'), capture('b')] }])).toEqual([]);
  });

  it('refuses a walkthrough step at or after clipSeconds', () => {
    const tour = {
      name: 'tour',
      mode: 'walkthrough',
      clipSeconds: 6,
      sides: [capture('a')],
      steps: [
        { at: 1, text: 'Open the menu' },
        { at: 6, text: 'Too late' },
      ],
    };

    expect(rule([tour])).toEqual(['error evidence_step_after_clip viewports[0].steps[1].at']);
  });

  describe('step timing', () => {
    const tour = (at: unknown[], clipSeconds: unknown = 6) => ({
      name: 'tour',
      mode: 'walkthrough',
      clipSeconds,
      sides: [capture('a')],
      steps: at.map((time, index) => ({ at: time, text: `Step ${index + 1}` })),
    });

    it('refuses steps out of order, at the same time, or closer than two caption fades', () => {
      expect(rule([tour([3, 1])])).toEqual(['error evidence_steps_order viewports[0].steps[1].at']);
      expect(rule([tour([1, 1])])).toEqual(['error evidence_steps_order viewports[0].steps[1].at']);
      expect(rule([tour([1, 1.2])])).toEqual(['error evidence_steps_order viewports[0].steps[1].at']);
      expect(rule([tour([1, 1.6])])).toEqual(['error evidence_steps_order viewports[0].steps[1].at']);
      expect(rule([tour([1, 1.7, 3])])).toEqual([]);
    });

    describe('a zoom focus', () => {
      const region = { x: 0, y: 0, w: 100, h: 60 };
      const focused = (at: number[], clipSeconds = 6) => ({
        ...tour(at, clipSeconds),
        steps: at.map((time, index) => ({ at: time, text: `Step ${index + 1}`, focus: region })),
      });
      const zoomed = (merged: object, viewport: object) =>
        evidenceScopeRule(merged, {}, template, { viewports: [viewport] }).map(
          (found) => `${found.severity} ${found.code} ${found.path}`
        );
      const zoom = { motion: { focus: 'zoom', zoom: { ramp: 1 } } };

      it('a zoom focus refuses steps closer than its ramp', () => {
        expect(zoomed(zoom, focused([0.5, 1.4]))).toEqual(['error evidence_focus_ramp viewports[0].steps[1].at']);
        expect(zoomed(zoom, focused([0.5, 1.6]))).toEqual([]);

        const [found] = evidenceScopeRule(zoom, {}, template, { viewports: [focused([0.5, 1.4])] });

        expect(found.message).toContain('step 2');
        expect(found.hint).toContain('motion.zoom.ramp');
      });

      it('› nor a last step within the ramp of the end', () => {
        expect(zoomed(zoom, focused([1, 5.2]))).toEqual(['error evidence_focus_ramp viewports[0].steps[1].at']);
        expect(zoomed(zoom, focused([1, 4.8]))).toEqual([]);
      });

      it('› reads the default ramp of 0.4 without motion.zoom.ramp', () => {
        expect(zoomed({ motion: { focus: 'zoom' } }, focused([1, 5.65]))).toEqual([
          'error evidence_focus_ramp viewports[0].steps[1].at',
        ]);
        expect(zoomed({ motion: { focus: 'zoom', zoom: null } }, focused([1, 5.5]))).toEqual([]);
      });

      it('› spotlight and highlight keep the caption spacing only', () => {
        for (const focus of ['spotlight', 'highlight']) {
          expect(zoomed({ motion: { focus, zoom: { ramp: 1 } } }, focused([0.5, 1.4, 5.2]))).toEqual([]);
        }
      });

      it('› refuses a ramp the walkthrough zoom cannot take, at motion.zoom.ramp', () => {
        for (const ramp of [0, 2.5]) {
          const merged = { motion: { focus: 'zoom', zoom: { ramp } } };
          const [found, ...rest] = evidenceScopeRule(merged, {}, template, { viewports: [focused([1, 4], 8)] });

          expect(rest).toEqual([]);
          expect(found).toMatchObject({ severity: 'error', code: 'evidence_focus_ramp', path: 'motion.zoom.ramp' });
          expect(found.root).toBeUndefined();
          expect(found.hint).toContain('2');
        }

        const twice = evidenceScopeRule({ motion: { focus: 'zoom', zoom: { ramp: 0 } } }, {}, template, {
          viewports: [focused([1, 4], 8), { ...focused([1, 4], 8), name: 'phone' }],
        });

        expect(twice.map((found) => found.path)).toEqual(['motion.zoom.ramp']);
        expect(zoomed({ motion: { focus: 'zoom', zoom: { ramp: 2 } } }, focused([1, 4], 8))).toEqual([]);
        expect(zoomed({ motion: { focus: 'spotlight', zoom: { ramp: 0 } } }, focused([1, 4], 8))).toEqual([]);
        expect(zoomed({ motion: { focus: 'zoom', zoom: { ramp: 0 } } }, tour([1, 4], 8))).toEqual([]);
      });

      it('› a walkthrough with no focus has no zoom to time', () => {
        expect(zoomed(zoom, tour([0.5, 1.4]))).toEqual([]);
      });
    });

    it('names the step and the spacing in the message', () => {
      const [found] = evidenceScopeRule({}, {}, template, { viewports: [tour([1, 1.2])] });

      expect(found.message).toContain('step 2');
      expect(found.message).toContain('0.6s');
    });

    it('refuses a step too close to the end of the clip for its fade', () => {
      expect(rule([tour([1, 5.9])])).toEqual(['error evidence_step_near_end viewports[0].steps[1].at']);
      expect(rule([tour([5.7])])).toEqual(['error evidence_step_near_end viewports[0].steps[0].at']);
      expect(rule([tour([1, 5.6])])).toEqual([]);
    });

    it('reads clipSeconds and at as seconds or m:ss', () => {
      expect(rule([tour([8], '0:10')])).toEqual([]);
      expect(rule(['0:07'].map((at) => tour([at])))).toEqual([
        'error evidence_step_after_clip viewports[0].steps[0].at',
      ]);
      expect(rule([tour(['0:01', '0:03'], '0:06')])).toEqual([]);
      expect(rule([tour(['0:03', '0:01'])])).toEqual(['error evidence_steps_order viewports[0].steps[1].at']);
    });

    it('keeps the fade it assumes in step with the partial', () => {
      const partial = JSON.parse(
        readFileSync(
          path.resolve(import.meta.dirname, '../../leclap-creative-kit/src/partials/evidence-walkthrough.json'),
          'utf8'
        )
      ) as { variables: { captionFade: number } };

      expect(partial.variables.captionFade).toBe(CAPTION_FADE);
    });
  });

  it('advises when steps sit on a compare viewport', () => {
    const found = rule([
      { name: 'desktop', sides: [capture('a'), capture('b')], steps: [{ at: 1, text: 'Look here' }] },
    ]);

    expect(found).toEqual(['warn evidence_steps_unused viewports[0].steps']);
  });

  it('a focus on a compare step warns evidence_focus_unused', () => {
    const found = rule([
      {
        name: 'desktop',
        sides: [capture('a'), capture('b')],
        steps: [{ at: 1, text: 'Look here', focus: { x: 0, y: 0, w: 10, h: 10 } }],
      },
    ]);

    expect(found).toEqual([
      'warn evidence_steps_unused viewports[0].steps',
      'warn evidence_focus_unused viewports[0].steps[0].focus',
    ]);
  });

  it('a cursor is drawn on a compare side as on a walkthrough: no finding either way', () => {
    const compare = rule([
      { name: 'desktop', sides: [capture('a'), { ...capture('b'), cursor: 'raw/desktop-after.cursor.json' }] },
    ]);
    const walkthrough = rule([
      { name: 'tour', mode: 'walkthrough', sides: [{ ...capture('a'), cursor: 'raw/tour.cursor.json' }] },
    ]);

    expect(compare).toEqual([]);
    expect(walkthrough).toEqual([]);
  });

  it('advises when a walkthrough sets freeze, slowmo, zoom or spotlight', () => {
    const found = rule([
      {
        name: 'tour',
        mode: 'walkthrough',
        sides: [capture('a')],
        freeze: { at: 2 },
        slowmo: { at: 1, span: 1 },
        zoom: { x: 0, y: 0, w: 10, h: 10 },
        spotlight: { x: 0, y: 0, w: 10, h: 10 },
      },
    ]);

    expect(found).toEqual([
      'warn evidence_walkthrough_keys_unused viewports[0].freeze',
      'warn evidence_walkthrough_keys_unused viewports[0].slowmo',
      'warn evidence_walkthrough_keys_unused viewports[0].zoom',
      'warn evidence_walkthrough_keys_unused viewports[0].spotlight',
    ]);
  });

  it('advises when a walkthrough sets reveal', () => {
    const found = rule([{ name: 'tour', mode: 'walkthrough', sides: [capture('a')], reveal: 'wipe' }]);

    expect(found).toEqual(['warn evidence_walkthrough_keys_unused viewports[0].reveal']);
  });

  it('advises when a walkthrough sets wipeFrom', () => {
    const found = rule([{ name: 'tour', mode: 'walkthrough', sides: [capture('a')], wipeFrom: 'left' }]);

    expect(found).toEqual(['warn evidence_walkthrough_keys_unused viewports[0].wipeFrom']);
  });

  it('advises when a compare sets wipeFrom without reveal wipe', () => {
    const sides = [capture('a'), capture('b')];

    expect(rule([{ name: 'desktop', sides, wipeFrom: 'bottom' }])).toEqual([
      'warn evidence_wipe_unused viewports[0].wipeFrom',
    ]);
    expect(rule([{ name: 'desktop', sides, reveal: 'side-by-side', wipeFrom: 'bottom' }])).toEqual([
      'warn evidence_wipe_unused viewports[0].wipeFrom',
    ]);
    expect(rule([{ name: 'desktop', sides, reveal: 'wipe', wipeFrom: 'bottom' }])).toEqual([]);
  });

  it('advises on what a sequence ignores', () => {
    const rect = { x: 0, y: 0, w: 10, h: 10 };
    const viewport = { name: 'desktop', sides: [capture('a'), capture('b')], zoom: rect, slowmo: { at: 1, span: 1 } };

    expect(rule([viewport])).toEqual([]);
    expect(rule([{ ...viewport, reveal: 'sequence' }])).toEqual([
      'warn evidence_sequence_keys_unused viewports[0].slowmo',
      'warn evidence_sequence_keys_unused viewports[0].zoom',
    ]);
  });

  it('refuses a closeUp on one side only, and advises on one in a walkthrough', () => {
    const near = { ...capture('a'), closeUp: { x: 0, y: 0, w: 10, h: 10 } };

    expect(rule([{ name: 'desktop', sides: [near, near] }])).toEqual([]);
    expect(rule([{ name: 'desktop', sides: [near, capture('b')] }])).toEqual([
      'error evidence_close_up_sides viewports[0].sides[1].closeUp',
    ]);
    expect(rule([{ name: 'tour', mode: 'walkthrough', sides: [near] }])).toEqual([
      'warn evidence_walkthrough_keys_unused viewports[0].sides[0].closeUp',
    ]);
  });

  describe('a wipe with a highlight on each side', () => {
    const box = { x: 0, y: 0, w: 4, h: 4 };
    const lit = (reveal?: string) => ({
      name: 'desktop',
      ...(reveal && { reveal }),
      sides: [
        { capture: 'a', pane: { title: 'a' }, highlight: box },
        { capture: 'b', pane: { title: 'b' }, highlight: box },
      ],
    });
    const found = (merged: object, viewport: object) =>
      evidenceScopeRule(merged, {}, template, { viewports: [viewport] }).map(
        (item) => `${item.severity} ${item.code} ${item.path}`
      );
    const refused = ['error evidence_wipe_highlight viewports[0].reveal'];

    it('refuses highlights that follow the zoom (highlight.follow), naming the fix', () => {
      const [finding] = evidenceScopeRule({ highlight: { follow: true } }, {}, template, {
        viewports: [lit('wipe')],
      });

      expect(finding).toMatchObject({
        severity: 'error',
        code: 'evidence_wipe_highlight',
        path: 'viewports[0].reveal',
      });
      expect(finding.hint).toContain('reveal');
      expect(finding.hint).toContain('highlight');
    });

    it('refuses a zoom on the highlights', () => {
      expect(found({ motion: { zoom: { target: 'highlight' } } }, lit('wipe'))).toEqual(refused);
    });

    it('refuses a spotlight on the highlights', () => {
      expect(found({ motion: { spotlight: { target: 'highlight' } } }, lit('wipe'))).toEqual(refused);
    });

    it('keeps a wipe valid with no highlight, one highlight, or highlights drawn as plain frames', () => {
      const plain = { name: 'desktop', reveal: 'wipe', sides: [capture('a'), capture('b')] };
      const one = { ...lit('wipe'), sides: [lit().sides[0], capture('b')] };

      expect(found({ highlight: { follow: true }, motion: { zoom: { target: 'highlight' } } }, plain)).toEqual([
        'warn evidence_highlight_missing viewports[0].sides',
      ]);
      expect(found({ motion: { zoom: { target: 'highlight' } } }, one)).toEqual([
        'warn evidence_highlight_missing viewports[0].sides',
      ]);
      expect(found({}, lit('wipe'))).toEqual([]);
    });

    it('does not apply to a side-by-side viewport', () => {
      expect(found({ motion: { zoom: { target: 'highlight' } } }, lit('side-by-side'))).toEqual([]);
    });
  });

  it('accepts compare content written before mode existed', () => {
    const example = JSON.parse(
      readFileSync(
        path.resolve(
          import.meta.dirname,
          '../../leclap-creative-kit/src/templates/evidence/evidence.content.example.json'
        ),
        'utf8'
      )
    ) as { viewports: object[] };

    expect(rule(example.viewports)).toEqual([]);
  });

  describe('the walkthrough step cap', () => {
    const evidence = JSON.parse(
      readFileSync(
        path.resolve(import.meta.dirname, '../../leclap-creative-kit/src/templates/evidence/evidence.json'),
        'utf8'
      )
    ) as { global: { fields: object } };
    const tooLong = (count: number) => {
      const steps = Array.from({ length: count }, (_, index) => ({ at: index + 1, text: `Step ${index + 1}` }));
      const out = resolveFields(
        { global: { fields: evidence.global.fields }, sections: [] },
        {
          summary: 'x',
          viewports: [{ name: 'tour', mode: 'walkthrough', clipSeconds: 20, sides: [{ capture: 'a.webm' }], steps }],
        }
      );

      return out.issues
        .map((issue) => `${issue.code} ${issue.path}`)
        .includes('field_list_too_long viewports[0].steps');
    };

    it('takes a fifth step, the old boundary, up to twelve', () => {
      expect([1, 4, 5, 10, 12].map(tooLong)).toEqual([false, false, false, false, false]);
    });

    it('refuses a thirteenth step', () => {
      expect(tooLong(13)).toBe(true);
    });
  });
});

describe('evidence rules: where validation reports a viewport finding', () => {
  const viewport = {
    type: 'object',
    properties: {
      name: { type: 'text' },
      mode: { type: 'text' },
      sides: { type: 'list', items: { type: 'object', properties: { capture: { type: 'text' } } } },
    },
  };
  const template = {
    global: {
      orientation: 'landscape',
      fields: { viewports: { type: 'list', items: viewport } },
      scopes: { evidence: { project: 'evidence', defaults: {} } },
    },
    sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
  };
  const paths = (viewports: object[]) =>
    (new BaseTemplateValidator().validateTemplate(template, { fields: { viewports } }).errors ?? []).map(
      (error) => `${error.code} ${error.path}`
    );

  it('roots the path at the content (viewports[i]), not at the evidence config block', () => {
    expect(paths([{ name: 'desktop', sides: [{ capture: 'a.webm' }] }])).toContain(
      'evidence_mode_sides viewports[0].sides'
    );
  });

  it('keeps a finding about a block key under its scope', () => {
    const errors = new BaseTemplateValidator().validateTemplate(template, {
      fields: { viewports: [{ name: 'a' }], text: { titleLines: 2 } },
      project: { evidence: { labels: { position: 'row' } } },
    }).errors;

    expect((errors ?? []).map((error) => `${error.code} ${error.path}`)).toContain(
      'scope_ignored_key evidence.text.titleLines'
    );
  });
});

describe('evidence rules: a backdrop and the transition', () => {
  const found = (transition: unknown, theme: object = { backdrop: 'pictures/dusk.png' }) =>
    evidenceScopeRule({ theme, transition }, {}, template, {}).filter(
      ({ code }) => code === 'evidence_backdrop_transition'
    );

  it.each(['fade', 'dissolve', 'wipeleft', 'circleopen', 'iris', 'cut'])('says nothing about %s', (type) => {
    expect(found({ type, duration: 0.4 })).toEqual([]);
  });

  it.each(['slideleft', 'fadeblack', 'fadewhite', 'zoomin', 'pixelize'])(
    'names %s, which moves or flashes it',
    (type) => {
      const [finding, ...rest] = found({ type, duration: 0.4 });

      expect(rest).toEqual([]);
      expect(finding).toMatchObject({ path: 'transition.type', severity: 'warn' });
      expect(finding.message).toContain(`"${type}"`);
    }
  );

  it('says nothing without a backdrop', () => {
    expect(found({ type: 'slideleft' }, {})).toEqual([]);
    expect(found({ type: 'slideleft' }, { backdrop: null })).toEqual([]);
  });
});

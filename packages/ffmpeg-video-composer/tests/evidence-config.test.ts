import { describe, it, expect } from 'vitest';
import { ProjectFileSchema, projectFileJsonSchema } from '@/schemas/project-file.schemas';
import { EvidenceConfigSchema, evidenceConfigJsonSchema } from '@/schemas/evidence.schemas';
import { EVIDENCE_MUSIC_DEFAULT_TRACK, EVIDENCE_MUSIC_TRACKS } from '@/schemas/evidence-music-tracks';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';
import { contentJsonSchema } from '@/services/content-schema';

type Bag = Record<string, unknown>;

const issuesOf = (value: unknown) => {
  const parsed = ProjectFileSchema.safeParse(value);

  return parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
};

describe('the evidence block of leclap.config.json', () => {
  it('accepts a house style, every key optional', () => {
    const evidence = {
      fps: 25,
      transition: { type: 'fade', duration: 0.4 },
      watermark: { url: 'brand/logo.png', scale: 0.1 },
      sides: { before: { badge: 'AVANT' }, after: { badge: 'APRÈS', chip: null } },
      theme: { before: '#8f0004', after: '#155138', displayFont: 'Oswald' },
      highlight: { thickness: 6, trace: 'path' },
      motion: { hold: null, zoom: { ramp: 0.4 } },
      header: { product: 'Shop', ticket: false },
    };

    expect(issuesOf({ evidence })).toEqual([]);
    expect(issuesOf({ evidence: {} })).toEqual([]);
  });

  it('takes the walkthrough spotlight look and each key that adjusts it, within their bounds', () => {
    const spotlight = (value: Record<string, unknown>) => ({ evidence: { motion: { spotlight: value } } });

    expect(
      issuesOf(
        spotlight({
          look: 'lift',
          dim: 0.4,
          color: '#101010',
          desaturate: 0.5,
          radius: 20,
          feather: 8,
          settle: 0.3,
          glide: false,
          ring: { width: 3, color: '#ff8800', glow: 0.4, delay: 0.1 },
          lift: { scale: 1.03, shadow: 0.2 },
        })
      )
    ).toEqual([]);
    expect(issuesOf(spotlight({ look: 'neon' }))).not.toEqual([]);
    expect(issuesOf(spotlight({ radius: 41 }))).not.toEqual([]);
    expect(issuesOf(spotlight({ feather: 31 }))).not.toEqual([]);
    expect(issuesOf(spotlight({ settle: 2 }))).not.toEqual([]);
    expect(issuesOf(spotlight({ ring: { width: 9 } }))).not.toEqual([]);
    expect(issuesOf(spotlight({ lift: { scale: 1.2 } }))).not.toEqual([]);
  });

  it('takes a click sound and a music bed (#262), and refuses what the engine would not play', () => {
    const evidence = (extra: Record<string, unknown>) => ({ evidence: extra });

    expect(issuesOf(evidence({ cursor: { click: { sound: true } } }))).toEqual([]);
    expect(issuesOf(evidence({ cursor: { click: { sound: { volume: 0.1 } } } }))).toEqual([]);
    expect(issuesOf(evidence({ cursor: { click: { sound: { volume: 3 } } } }))).not.toEqual([]);
    expect(issuesOf(evidence({ cursor: { click: { sound: 'loud' } } }))).not.toEqual([]);
    expect(issuesOf(evidence({ music: { src: 'brand/bed.mp3', volume: 0.2 } }))).toEqual([]);
    expect(issuesOf(evidence({ music: { volume: 0.2 } }))).toEqual([]);
    expect(issuesOf(evidence({ music: { src: 'brand/bed.mp3', volume: 2 } }))).not.toEqual([]);
    expect(issuesOf(evidence({ music: { src: 'brand/bed.mp3', fadeIn: 1 } }))).not.toEqual([]);
  });

  it('takes a library track or true for the music bed, and refuses an unknown id or a src beside a track', () => {
    const evidence = (music: unknown) => ({ evidence: { music } });

    expect(issuesOf(evidence({ track: 'lofi-chill', volume: 0.2 }))).toEqual([]);
    expect(issuesOf(evidence(true))).toEqual([]);
    expect(issuesOf(evidence(false))).toEqual([]);
    expect(issuesOf(evidence({ track: 'lofi-chill', src: 'brand/bed.mp3' }))).not.toEqual([]);
    expect(issuesOf(evidence({ track: '../../etc/passwd' }))).not.toEqual([]);
    expect(issuesOf(evidence({ track: '' }))).not.toEqual([]);

    const unknown = issuesOf(evidence({ track: 'no-such-track' })).join('\n');

    expect(unknown).toContain('no-such-track');
    for (const id of EVIDENCE_MUSIC_TRACKS) expect(unknown).toContain(id);
  });

  it('refuses a track that is not a string', () => {
    for (const track of [5, null, true, ['lofi-chill'], {}]) {
      expect(issuesOf({ evidence: { music: { track } } })).not.toEqual([]);
    }
  });

  it('names the default bed track, a real id of the list', () => {
    expect(EVIDENCE_MUSIC_DEFAULT_TRACK).toBe('afterword-zen-lofi');
    expect(EVIDENCE_MUSIC_TRACKS).toContain(EVIDENCE_MUSIC_DEFAULT_TRACK);
  });

  it('takes the parity knobs: card style, card brand, glow, sheen, clap, signature, label row, pane border', () => {
    const evidence = {
      cards: {
        style: 'kinetic',
        mark: 'brand/icon.svg',
        wordmark: 'LeClap',
        headlineGradient: ['#aeb2fb', '#ffa8bf', '#fff685'],
        glow: true,
        sheen: true,
      },
      theme: { introGlow: '#7c83fd@0.16', outroGlow: '#ff8aae@0.12' },
      audio: { clap: { at: 'end - 1', volume: 0.5 } },
      outro: { summary: true },
      header: { signature: 'Made with LeClap' },
      labels: { position: 'row' },
      callout: { delay: 0.15 },
      text: { descWeight: 300 },
      layout: { paneBorder: 1 },
    };

    expect(issuesOf({ evidence })).toEqual([]);
    expect(issuesOf({ evidence: { cards: { style: 'flashy' } } })[0]).toMatch(/^evidence\.cards\.style: /);
    expect(issuesOf({ evidence: { cards: { headlineGradient: ['#ffffff'] } } })[0]).toMatch(
      /^evidence\.cards\.headlineGradient: /
    );
    expect(issuesOf({ evidence: { labels: { position: 'left' } } })[0]).toMatch(/^evidence\.labels\.position: /);
    expect(issuesOf({ evidence: { layout: { paneBorder: 9 } } })[0]).toMatch(/^evidence\.layout\.paneBorder: /);
    expect(issuesOf({ evidence: { text: { descWeight: 950 } } })[0]).toMatch(/^evidence\.text\.descWeight: /);
    expect(issuesOf({ evidence: { audio: { clap: { volume: 3 } } } })[0]).toMatch(/^evidence\.audio\.clap\.volume: /);
    expect(issuesOf({ evidence: { audio: { clap: null }, cards: { mark: null, headlineGradient: null } } })).toEqual(
      []
    );
  });

  it('takes the lineage knobs: flat cards, a logo beat, a corner mark, a weight per role, the row badge and mark', () => {
    const evidence = {
      cards: {
        style: 'flat',
        headlineWeight: 700,
        summaryWeight: 500,
        ticketWeight: 500,
        badgeWeight: 700,
        logoBeat: {
          media: 'brand/logo-intro.gif',
          width: 960,
          duration: 4.2,
          until: 3.1,
          audio: 'brand/jingle.m4a',
          text: { image: 'brand/logo-text.png', fade: 0.3 },
          mark: {
            image: 'brand/logo-mark.png',
            from: [226.7, 300.7],
            size: 119,
            move: 0.6,
            to: [32, 32],
            scale: 0.4692,
          },
        },
      },
      cornerMark: { url: 'brand/mark.png', position: [32, 32], width: 56, opacity: 0.9 },
      text: { titleWeight: 700, descGap: 12 },
      labels: { weight: 700, badgeWidth: 114, gap: 15 },
      callout: { weight: 500, markSize: 14, markStroke: 3, top: -1 },
    };

    expect(issuesOf({ evidence })).toEqual([]);
    expect(issuesOf({ evidence: { cards: { logoBeat: null }, cornerMark: null } })).toEqual([]);
    expect(issuesOf({ evidence: { cards: { headlineWeight: 950 } } })[0]).toMatch(/^evidence\.cards\.headlineWeight: /);
    expect(issuesOf({ evidence: { cards: { logoBeat: { width: 960 } } } })[0]).toMatch(
      /^evidence\.cards\.logoBeat\.media: /
    );
    expect(issuesOf({ evidence: { callout: { markStroke: 0 } } })[0]).toMatch(/^evidence\.callout\.markStroke: /);
  });

  it('takes the lineage-B knobs: document cards, the outro kind, the copy column, the ring, the header band', () => {
    const evidence = {
      cards: { style: 'document' },
      outro: { kind: 'REVIEW FOCUS', summary: true },
      labels: { position: 'column' },
      layout: { ring: 2, paneRadius: 24 },
      header: { band: true, meta: true },
      theme: { inkFaint: '#696969' },
    };

    expect(issuesOf({ evidence })).toEqual([]);
    expect(issuesOf({ evidence: { outro: { kind: null } } })).toEqual([]);
    expect(issuesOf({ evidence: { layout: { ring: 9 } } })[0]).toMatch(/^evidence\.layout\.ring: /);
    expect(issuesOf({ evidence: { header: { meta: 'MOBILE' } } })[0]).toMatch(/^evidence\.header\.meta: /);
    expect(issuesOf({ evidence: { outro: { kind: 'A'.repeat(25) } } })[0]).toMatch(/^evidence\.outro\.kind: /);
  });

  it('takes the lineage-C knobs: slate cards and title slates, the heading line, captions, zoom and marks per pane', () => {
    const evidence = {
      cards: {
        style: 'slate',
        slates: true,
        slateDuration: 3,
        marker: '#f7bfad',
        footer: 'Recorded interface · local preview',
        tag: 'tasknest.example',
        wordmark: 'Task',
        wordmarkAccent: 'Nest',
      },
      theme: { accent: '#904233' },
      outro: { subtitle: 'A'.repeat(155), subtitleLength: 200 },
      header: { productSize: 28, productWeight: 700, productColor: '#904233', position: [24, 22] },
      labels: { position: 'caption' },
      highlight: { follow: true },
      motion: {
        zoom: { target: 'highlight', delay: 2, padding: 20, frame: 'pane', scale: 1.9, ramp: 0.65 },
        spotlight: { target: 'highlight', follow: true, dim: 0.65, color: '#fef9f3' },
      },
    };

    expect(issuesOf({ evidence })).toEqual([]);
    expect(issuesOf({ evidence: { cards: { marker: null, footer: null, tag: null, wordmarkAccent: null } } })).toEqual(
      []
    );
    expect(issuesOf({ evidence: { outro: { subtitle: 'A'.repeat(241) } } })[0]).toMatch(/^evidence\.outro\.subtitle: /);
    expect(issuesOf({ evidence: { motion: { zoom: { target: 'pane' } } } })[0]).toMatch(
      /^evidence\.motion\.zoom\.target: /
    );
    expect(issuesOf({ evidence: { header: { position: [24] } } })[0]).toMatch(/^evidence\.header\.position: /);
  });

  it('takes the poster style and the typed look of the player bar, never its markup', () => {
    const player = {
      background: '$color.bg',
      line: '#ebebeb',
      ink: '$color.fg',
      meta: '$color.muted',
      accent: '$color.accent2',
      disc: ['#9298fb', '#ffa8bf'],
      glyph: '$color.bg',
      triangle: [20, 16.9, 39.2, 39.1],
      holes: 'transparent',
      titleFont: 'Ubuntu',
      titleWeight: 700,
      titleLeading: 20,
      metaLeading: 44,
      metaFont: 'Ubuntu',
      metaWeight: 500,
      metaGap: 6,
      labelFont: 'Ubuntu',
      labelWeight: 700,
      arrow: false,
    };

    expect(issuesOf({ evidence: { poster: { style: 'player', player } } })).toEqual([]);
    expect(issuesOf({ evidence: { poster: { style: 'movie' } } })[0]).toMatch(/^evidence\.poster\.style: /);
    expect(issuesOf({ evidence: { poster: { player: { ink: 'red;}' } } } })[0]).toMatch(
      /^evidence\.poster\.player\.ink: /
    );
    expect(issuesOf({ evidence: { poster: { player: { titleFont: 'a{b' } } } })[0]).toMatch(
      /^evidence\.poster\.player\.titleFont: /
    );
    // The theme fonts' allow-list: a comment, a function or an escape is not a family on the poster either.
    for (const family of ['Rubik /*', 'Foo(', 'Rubik\\']) {
      expect(issuesOf({ evidence: { poster: { player: { metaFont: family } } } })[0]).toMatch(
        /^evidence\.poster\.player\.metaFont: /
      );
    }
    expect(issuesOf({ evidence: { poster: { footer: { html: '<b>x</b>', height: 88 } } } })[0]).toMatch(
      /^evidence\.poster: /
    );
  });

  it('takes a line-break mode for titles and descriptions and refuses any other with its path', () => {
    expect(issuesOf({ evidence: { text: { wrap: 'wrap' } } })).toEqual([]);
    expect(issuesOf({ evidence: { text: { wrap: 'balance' } } })).toEqual([]);
    expect(issuesOf({ evidence: { text: { wrap: 'balance } body { display: none' } } })[0]).toMatch(
      /^evidence\.text\.wrap: /
    );
  });

  it('takes highlight.paneInset from -64 to 64 and refuses any other with its path', () => {
    expect(issuesOf({ evidence: { highlight: { paneInset: -6 } } })).toEqual([]);
    expect(issuesOf({ evidence: { highlight: { paneInset: 64 } } })).toEqual([]);
    expect(issuesOf({ evidence: { highlight: { paneInset: -65 } } })[0]).toMatch(/^evidence\.highlight\.paneInset: /);
  });

  it('names an unknown key and an out-of-range value by path', () => {
    expect(issuesOf({ evidence: { highlight: { thicknes: 4 } } })[0]).toMatch(/^evidence\.highlight: .*thicknes/);
    expect(issuesOf({ evidence: { highlight: { thickness: 400 } } })[0]).toMatch(/^evidence\.highlight\.thickness: /);
    expect(issuesOf({ evidence: { layout: { fit: 'stretch' } } })[0]).toMatch(/^evidence\.layout\.fit: /);
    expect(issuesOf({ evidence: { colour: 1 } })[0]).toMatch(/^evidence: .*colour/);
  });

  it('describes itself as a JSON Schema generated from the same source', () => {
    const schema = evidenceConfigJsonSchema() as { properties: Record<string, Bag>; additionalProperties?: boolean };

    expect(Object.keys(schema.properties).sort()).toEqual(Object.keys(EvidenceConfigSchema.shape).sort());
    expect(schema.additionalProperties).toBe(false);
    expect((schema.properties.highlight.properties as Record<string, Bag>).thickness).toMatchObject({
      type: 'number',
      maximum: 32,
    });
  });

  it('refuses a slow-motion factor of 1 (normal speed), like the render, in zod and in the JSON Schema', () => {
    const slowmo = (factor: number) => ({ evidence: { motion: { slowmo: { factor } } } });

    expect(issuesOf(slowmo(1))[0]).toMatch(/^evidence\.motion\.slowmo\.factor: .*not 1 \(normal speed\)/);
    expect(issuesOf(slowmo(5))[0]).toMatch(/^evidence\.motion\.slowmo\.factor: /);
    expect(issuesOf(slowmo(0.5))).toEqual([]);
    expect(issuesOf(slowmo(2))).toEqual([]);

    const motion = (evidenceConfigJsonSchema() as { properties: Record<string, Bag> }).properties.motion;
    const factor = JSON.stringify(motion);

    expect(factor).toContain('"exclusiveMaximum":1');
    expect(factor).toContain('"exclusiveMinimum":1');
  });

  it('takes the wipe look in motion.wipe: direction, timing, ease, handle and colour', () => {
    const wipe = (value: unknown) => issuesOf({ evidence: { motion: { wipe: value } } });

    expect(wipe({ from: 'bottom', duration: 1.2, ease: 'out', handle: false, color: '#000000' })).toEqual([]);
    expect(wipe({})).toEqual([]);
    expect(wipe({ from: 'up' })[0]).toMatch(/^evidence\.motion\.wipe\.from: /);
    expect(wipe({ duration: 0 })[0]).toMatch(/^evidence\.motion\.wipe\.duration: /);
    expect(wipe({ shadow: false })[0]).toMatch(/^evidence\.motion\.wipe: /);

    const motion = (evidenceConfigJsonSchema() as { properties: Record<string, Bag> }).properties.motion;
    const properties = (motion.properties as Record<string, Bag>).wipe.properties as Record<string, Bag>;

    expect(Object.keys(properties)).toEqual(['from', 'duration', 'ease', 'handle', 'color']);
    expect(properties.from).toMatchObject({ enum: ['right', 'left', 'top', 'bottom'] });
  });

  it('takes a camera that follows the cursor and a spring in motion.zoom, and refuses what the layout would', () => {
    const zoom = (value: Bag) => ({ evidence: { motion: { zoom: value } } });

    expect(
      issuesOf(zoom({ follow: 'cursor', deadZone: 0.3, idle: 1.5, minDwell: 0.4, easing: 'spring', damping: 0.8 }))
    ).toEqual([]);
    expect(issuesOf(zoom({ follow: 'region', easing: 'ease' }))).toEqual([]);
    expect(issuesOf(zoom({ follow: 'before' }))).toEqual([]);
    expect(issuesOf(zoom({ follow: 'after' }))).toEqual([]);
    expect(issuesOf(zoom({ follow: 'pointer' }))).not.toEqual([]);
    expect(issuesOf(zoom({ deadZone: 0.8 }))).not.toEqual([]);
    expect(issuesOf(zoom({ idle: 0 }))).not.toEqual([]);
    expect(issuesOf(zoom({ minDwell: 0 }))).not.toEqual([]);
    expect(issuesOf(zoom({ damping: 0.5 }))).not.toEqual([]);
  });

  it('takes the factor rule from the comparison layout: one schema, the same message', () => {
    const layout = ComparisonLayoutSchema.safeParse({
      type: 'comparison',
      panes: [{ source: 'a.mp4' }, { source: 'b.mp4' }],
      duration: 2,
      slowmo: { at: 0, span: 1, factor: 1 },
    });
    const issue = layout.success ? undefined : layout.error.issues.find((i) => i.path.includes('factor'));

    expect(issue?.message).toContain('not 1 (normal speed');
    expect(issuesOf({ evidence: { motion: { slowmo: { factor: 1 } } } })[0]).toContain(issue?.message);
  });
});

describe('render values a merged scope takes', () => {
  const template: Bag = {
    global: {
      orientation: 'landscape',
      fps: '{{ evidence.fps }}',
      fields: { ticket: { type: 'text' } },
      scopes: { evidence: { project: 'evidence', defaults: { fps: 30 } } },
    },
    sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
  };
  const validate = (fields: Bag) => new BaseTemplateValidator().validateTemplate(template, { fields });

  it('accepts a declared field and a key of the block', () => {
    expect(validate({ ticket: 'T-1', fps: 25, highlight: { thickness: 6 } }).errors ?? []).toEqual([]);
  });

  it('takes the phone layout and a ring colour, and refuses a portrait key it does not take or a colour that is not one', () => {
    const portrait = { top: 120, bottom: 54, padding: 32, gap: 32, paneRadius: 24, paneBorder: 1, ring: 6 };

    expect(
      validate({
        labels: { columnSide: 'right' },
        layout: { ringColor: '$color.ink', portrait: { ...portrait, ringColor: '#112233' } },
      }).errors ?? []
    ).toEqual([]);
    expect(validate({ layout: { ringColor: null } }).errors ?? []).toEqual([]);
    expect(validate({ layout: { portrait: { fit: 'cover' } } }).errors?.[0]).toMatchObject({
      code: 'scope_unknown_key',
      path: 'evidence.layout.portrait.fit',
    });
    expect(validate({ layout: { ringColor: 'red;negate' } }).errors?.[0]).toMatchObject({
      path: 'evidence.layout.ringColor',
    });
    expect(validate({ layout: { portrait: { ring: 9 } } }).errors?.[0]).toMatchObject({
      code: 'scope_invalid_value',
      path: 'evidence.layout.portrait.ring',
    });
    expect(issuesOf({ evidence: { layout: { portrait: { orientation: 'portrait' } } } })[0]).toMatch(
      /^evidence\.layout\.portrait: /
    );
  });

  it('refuses a key the block does not have, by path, with the nearest key', () => {
    const [error] = validate({ ticket: 'T-1', highlight: { thicknes: 6 } }).errors ?? [];

    expect(error).toMatchObject({ code: 'scope_unknown_key', path: 'evidence.highlight.thicknes' });
    expect(error.hint).toContain('thickness');
  });

  it('refuses a value out of range, by path', () => {
    const [error] = validate({ fps: 500 }).errors ?? [];

    expect(error).toMatchObject({ code: 'scope_invalid_value', path: 'evidence.fps' });
  });

  it('takes a label position per orientation, and refuses one its orientation cannot draw, with its path', () => {
    expect(validate({ labels: { position: { landscape: 'row', portrait: 'column' } } }).errors ?? []).toEqual([]);
    expect(validate({ labels: { position: { portrait: 'row' } } }).errors?.[0]?.path).toBe(
      'evidence.labels.position.portrait'
    );
    const [unknown] = validate({ labels: { position: { landscap: 'row' } } }).errors ?? [];

    expect(unknown).toMatchObject({
      code: 'scope_unknown_key',
      path: 'evidence.labels.position.landscap',
      suggestion: 'landscape',
    });
    expect(unknown.hint).toBe('Did you mean "landscape"?');
    expect(issuesOf({ evidence: { labels: { position: { landscape: 'column' } } } })[0]).toMatch(
      /^evidence\.labels\.position/
    );
  });

  it('refuses a key the label row does not use, wherever each half is set', () => {
    const validator = new BaseTemplateValidator();
    const row = { evidence: { labels: { position: 'row' } } };
    const viewport = { type: 'object', properties: { name: { type: 'text' }, orientation: { type: 'text' } } };
    const withViewports = {
      ...template,
      global: {
        ...(template.global as Bag),
        fields: { ticket: { type: 'text' }, viewports: { type: 'list', items: viewport } },
      },
    };
    const viewports = [{ name: 'desktop' }];
    const errors = (fields: Bag, project: Bag = row) =>
      (
        validator.validateTemplate(withViewports, { fields: { ticket: 'T-1', viewports, ...fields }, project })
          .errors ?? []
      ).map((error) => `${error.code} ${error.path}`);

    expect(errors({ text: { titleLines: 2 }, callout: { radius: 4, lines: 2 }, labels: { chipSize: 18 } })).toEqual([
      'scope_ignored_key evidence.labels.chipSize',
      'scope_ignored_key evidence.text.titleLines',
      'scope_ignored_key evidence.callout.lines',
      'scope_ignored_key evidence.callout.radius',
    ]);
    expect(errors({ text: { titleLeading: 30 }, labels: { position: 'pane' } })).toEqual([]);
    expect(errors({ text: { titleSize: 26 }, callout: { fontSize: 18 } })).toEqual([]);
    expect(errors({ labels: { position: 'row' }, text: { titleLeading: 30 } }, {})).toEqual([
      'scope_ignored_key evidence.text.titleLeading',
    ]);
    // A portrait viewport keeps the pane labels: there the key is used.
    expect(
      errors({ text: { titleLines: 2 }, viewports: [...viewports, { name: 'mobile', orientation: 'portrait' }] })
    ).toEqual([]);
  });

  it('advises when kinetic cards meet a face they do not draw', () => {
    const validator = new BaseTemplateValidator();
    const result = validator.validateTemplate(template, {
      fields: { ticket: 'T-1', theme: { displayFont: 'Ubuntu' } },
      project: { evidence: { cards: { style: 'kinetic' } } },
    });

    expect(result.success).toBe(true);
    expect(result.warnings?.map((warning) => `${warning.code} ${warning.path}`)).toEqual([
      'evidence_kinetic_font evidence.theme.displayFont',
    ]);
  });

  it('leaves a template without a backed scope alone', () => {
    const plain = { ...template, global: { orientation: 'landscape' } };

    expect(new BaseTemplateValidator().validateTemplate(plain, { fields: { anything: 1 } }).errors ?? []).toEqual([]);
  });
});

// Every `#/$defs/<name>` a schema points at, and the names it defines: an editor cannot resolve a dangling one.
function danglingRefs(schema: unknown): string[] {
  const text = JSON.stringify(schema);
  const defined = Object.keys(((schema as Bag).$defs as Bag | undefined) ?? {});
  const referenced = [...text.matchAll(/"\$ref":"#\/\$defs\/([^"]+)"/g)].map((match) => match[1]);

  return [...new Set(referenced)].filter((name) => !defined.includes(name));
}

describe('the content file JSON Schema', () => {
  const template = {
    global: {
      scopes: { evidence: { project: 'evidence', defaults: {} } },
      fields: [
        { name: 'ticket', type: 'text' },
        { name: 'views', type: 'list', items: { type: 'object', properties: { name: { type: 'text' } } } },
      ],
    },
    sections: [],
  };

  it('carries the definitions the keys of a typed block point at', () => {
    const schema = contentJsonSchema(template);

    expect(JSON.stringify(schema)).toContain('"$ref":"#/$defs/');
    expect(danglingRefs(schema)).toEqual([]);
  });

  it('leaves the leclap.config.json schema with no dangling reference either', () => {
    expect(danglingRefs(projectFileJsonSchema())).toEqual([]);
  });
});

describe('theme.fallbackFont', () => {
  it('takes a family name, or null for none', () => {
    expect(issuesOf({ evidence: { theme: { fallbackFont: 'Noto Sans' } } })).toEqual([]);
    expect(issuesOf({ evidence: { theme: { fallbackFont: 'Noto-Sans 2' } } })).toEqual([]);
    expect(issuesOf({ evidence: { theme: { fallbackFont: null } } })).toEqual([]);
  });

  it.each([
    'Rubik; color: red',
    'Rubik /*',
    'Foo(',
    'url(x)',
    'Rubik\\',
    'Rubik !important',
    'Rubik\nbody',
    'Rubik, Arial',
    "Ru'bik",
    'a'.repeat(65),
    '',
  ])('refuses %j as a family, with its path', (value) => {
    const issues = issuesOf({ evidence: { theme: { fallbackFont: value } } });

    expect(issues[0]).toContain('evidence.theme.fallbackFont');
    expect(issues[0]).toMatch(/a font family name|Too (big|small)/);
  });

  it('reports a family nothing bundles or declares as unknown_font, with the message of the other fonts', () => {
    const template: Bag = {
      global: {
        orientation: 'landscape',
        fields: { ticket: { type: 'text' } },
        scopes: { evidence: { project: 'evidence', defaults: { fps: 30 } } },
      },
      sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
    };
    const run = (theme: Bag, fonts: Bag[] = []) =>
      new BaseTemplateValidator().validateTemplate(template, {
        fields: { ticket: 'T-1', theme },
        project: { evidence: { fonts } },
      });
    const [error] = run({ fallbackFont: 'Noto Sanss' }).errors ?? [];

    expect(error).toMatchObject({ code: 'unknown_font', path: 'evidence.theme.fallbackFont' });
    expect(error.message).toBe(
      'Evidence theme: unknown fallback font "Noto Sanss" (known ids: rubik, oswald, bebas, … — or a .ttf filename)'
    );
    expect(run({ fallbackFont: 'Playfair Display' }).errors ?? []).toEqual([]);
    expect(run({ fallbackFont: 'Noto Sans' }, [{ family: 'Noto Sans', src: 'NotoSans.ttf' }]).errors ?? []).toEqual([]);
  });
});

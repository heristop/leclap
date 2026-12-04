import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EvidenceConfigSchema, ProjectFileSchema, TemplateValidator, expandSectionsSafe } from 'ffmpeg-video-composer';
import { APP_PARTIALS } from '../src/partials';

// `viewports[].sides[].redact` and `evidence.redact.block` reach the engine's redact keys: a pane's `redact` and the
// layout's `redactBlock` on a comparison, the video section's `options.redact` and `options.redactBlock` on a
// walkthrough. Content without them expands to the same sections as before.

type Bag = Record<string, any>;

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/templates/evidence');
const read = (file: string): Bag => JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
const SHELLS = ['evidence', 'evidence-dark', 'evidence-house'] as const;
const { $schema: _schema, _note, ...CONTENT } = read('evidence.content.example.json');
const template = (id: string = 'evidence'): Bag => ({ ...read(`${id}.json`), partials: APP_PARTIALS });

function expanded(values: Bag, project?: Bag, id?: string): Bag {
  const result = expandSectionsSafe(template(id), values, { project });

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  return result.data as Bag;
}

const EMAIL = { x: 100, y: 40, w: 200, h: 20 };
const CARD = { x: 10, y: 300, w: 80, h: 40 };
const compareWith = (redact?: Bag[], at = 1): Bag => {
  const [desktop, ...rest] = CONTENT.viewports;
  const sides = desktop.sides.map((side: Bag, index: number) => (index === at && redact ? { ...side, redact } : side));

  return { ...CONTENT, viewports: [{ ...desktop, sides }, ...rest] };
};
const walkthrough = (redact?: Bag[]): Bag => ({
  ...CONTENT,
  viewports: [
    {
      name: 'tour',
      mode: 'walkthrough',
      clipSeconds: 6,
      steps: [{ at: 1, text: 'Open the cart' }],
      sides: [{ capture: 'raw/tour.webm', ...(redact && { redact }) }],
    },
  ],
});
const sectionOf = (out: Bag, name: string): Bag => out.sections.find((entry: Bag) => entry.name === name);
const videoOf = (out: Bag): Bag => out.sections.find((entry: Bag) => entry.type === 'video');

describe('evidence redact: a comparison', () => {
  it('passes the list of a side to its pane and leaves the other pane alone', () => {
    const layout = sectionOf(expanded(compareWith([EMAIL, CARD])), 'compare_desktop').layout;

    expect(layout.panes[1].redact).toEqual([EMAIL, CARD]);
    expect(layout.panes[0]).not.toHaveProperty('redact');
    expect(layout).not.toHaveProperty('redactBlock');
  });

  it('redacts the before pane from sides[0]', () => {
    const layout = sectionOf(expanded(compareWith([EMAIL], 0)), 'compare_desktop').layout;

    expect(layout.panes[0].redact).toEqual([EMAIL]);
    expect(layout.panes[1]).not.toHaveProperty('redact');
  });

  it('takes the block size from the evidence block', () => {
    const project = { evidence: { redact: { block: 24 } } };

    expect(sectionOf(expanded(compareWith([EMAIL]), project), 'compare_desktop').layout.redactBlock).toBe(24);
    expect(sectionOf(expanded(compareWith(), project), 'compare_desktop').layout.redactBlock).toBe(24);
  });

  it('emits no redact key on a pane when the content gives none', () => {
    const layout = sectionOf(expanded(compareWith()), 'compare_desktop').layout;

    for (const pane of layout.panes) expect(pane).not.toHaveProperty('redact');
  });
});

describe('evidence redact: a walkthrough', () => {
  it('passes the list of the capture to the video section', () => {
    const video = videoOf(expanded(walkthrough([EMAIL, CARD])));

    expect(video.options.redact).toEqual([EMAIL, CARD]);
    expect(video.options).not.toHaveProperty('redactBlock');
  });

  it('takes the block size from the evidence block', () => {
    const video = videoOf(expanded(walkthrough([EMAIL]), { evidence: { redact: { block: 8 } } }));

    expect(video.options.redactBlock).toBe(8);
  });

  it('emits nothing without redact', () => {
    expect(videoOf(expanded(walkthrough())).options).not.toHaveProperty('redact');
  });
});

describe('evidence redact: the fields', () => {
  const validate = (fields: Bag, id?: string) => new TemplateValidator().validateTemplate(template(id), { fields });

  it.each(SHELLS)('%s declares the list with the same shape and a limit of 8', (id) => {
    const redact = read(`${id}.json`).global.fields.viewports.items.properties.sides.items.properties.redact;

    expect(redact).toMatchObject({ type: 'list', maxItems: 8 });
    expect(Object.keys(redact.items.properties)).toEqual(['x', 'y', 'w', 'h']);
    expect(redact).toEqual(
      read('evidence.json').global.fields.viewports.items.properties.sides.items.properties.redact
    );
  });

  it.each(SHELLS)('%s accepts 8 rects and refuses a 9th at its path', (id) => {
    const eight = Array.from({ length: 8 }, () => EMAIL);

    expect(validate(compareWith(eight), id).errors ?? []).toEqual([]);
    const [error] = validate(compareWith([...eight, EMAIL]), id).errors ?? [];

    expect(error.code).toBe('field_list_too_long');
    expect(error.message).toContain('viewports[0].sides[1].redact: 9 items, more than maxItems 8');
  });

  it('refuses a rect with no width', () => {
    const [error] = validate(compareWith([{ x: 0, y: 0, w: 0, h: 5 }])).errors ?? [];

    expect(error.message).toContain('viewports[0].sides[1].redact[0].w');
  });

  it('validates the block size in the project file', () => {
    expect(EvidenceConfigSchema.safeParse({ redact: { block: 16 } }).success).toBe(true);
    expect(ProjectFileSchema.safeParse({ evidence: { redact: { block: 2 } } }).success).toBe(false);
    expect(ProjectFileSchema.safeParse({ evidence: { redact: { block: 65 } } }).success).toBe(false);
  });
});

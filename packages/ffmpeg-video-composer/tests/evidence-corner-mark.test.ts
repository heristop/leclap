import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import type { LayerElement } from '@/core/html/html-element';
import { prepareHtmlLayer } from '@/core/html/html-layer';
import type { RasterFont } from '@/core/html/html-rasteriser';
import { layoutHtmlBoxes } from '@/services/html-node/html-rasteriser-node';

// The corner mark is drawn in every section after the logo beat, top left, where the header of the compare and
// walkthrough frames starts its ticket line. With a mark, the header's copy starts one gutter (24 px) right of the
// mark, laid out by Satori itself, at the documented default position and at the showcase's, in the house and in a
// plain shell. No header copy and no header icon may meet the mark; without a mark the header keeps its place.

type Bag = Record<string, any>;

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');
const fontsDir = path.join(kit, 'library/fonts');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(kit, file), 'utf8'));
const PARTIALS = ['evidence-cards', 'evidence-comparison', 'evidence-walkthrough', 'evidence-synthesis', 'logo-bumper'];
const GUTTER = 24;
const content = read('templates/evidence/evidence.content.example.json');
const walkthrough = {
  ...content,
  viewports: [
    content.viewports[0],
    {
      name: 'tour',
      mode: 'walkthrough',
      clipSeconds: 6,
      steps: [{ at: 1, text: 'Open the cart' }],
      sides: [{ capture: 'raw/tour.webm' }],
    },
  ],
};

function expanded(values: Bag, cornerMark: Bag | null, template = 'evidence-house'): Bag {
  const descriptor = read(`templates/evidence/${template}.json`);
  const partials = PARTIALS.map((id) => ({ id, ...read(`partials/${id}.json`) }));
  const project = { name: 'LeClap', brand: { icon: 'brand/icon.svg' }, evidence: { cornerMark } };
  const result = expandSectionsSafe({ ...descriptor, partials }, values, { project });

  if (!result.ok) throw new Error(JSON.stringify(result.error));

  return result.data as Bag;
}

function fontsFor(faces: { family: string; file: string; weights: number[] }[]): RasterFont[] {
  return faces.map((face) => ({ ...face, data: new Uint8Array(fs.readFileSync(path.join(fontsDir, face.file))) }));
}

// The keys ("0", "0.2", "0.2.1", as Satori reports them) of the elements that hold copy.
function copyKeys(element: LayerElement, key = '0'): string[] {
  const children = element.props.children ?? [];
  const own = children.some((child) => typeof child === 'string' && child.trim() !== '') ? [key] : [];

  return [
    ...own,
    ...children.flatMap((child, index) => (typeof child === 'string' ? [] : copyKeys(child, `${key}.${index}`))),
  ];
}

// The boxes of the text runs of an html layer, in frame pixels, as Satori lays them out.
async function textBoxes(input: Bag): Promise<{ left: number; top: number; right: number; bottom: number }[]> {
  const [x, y] = String(input.options.position).split(':').map(Number);
  const css = String(input.css).replace(/\$color\.\w+/g, '#ffffff');
  const prepared = prepareHtmlLayer({ html: input.html, css, width: input.width, height: input.height }, 'Rubik');
  const boxes = await layoutHtmlBoxes({
    element: prepared.element,
    width: input.width,
    height: input.height,
    fonts: fontsFor(prepared.faces),
  });

  return copyKeys(prepared.element)
    .flatMap((key) => {
      const box = boxes.get(key);

      return box && box.width > 0 ? [box] : [];
    })
    .map((box) => ({
      left: x + box.left,
      top: y + box.top,
      right: x + box.left + box.width,
      bottom: y + box.top + box.height,
    }));
}

type Box = { left: number; top: number; right: number; bottom: number };

const MARKS = [
  { label: 'the documented default', mark: { url: 'brand/mark.png', position: [32, 32], width: 56 } },
  { label: 'the showcase', mark: { url: 'brand/mark.png', position: [64, 48], width: 48 } },
];
const TEMPLATES = ['evidence-house', 'evidence'];

const inputsNamed = (out: Bag, name: string): { entry: Bag; input: Bag }[] =>
  out.sections.flatMap((entry: Bag) =>
    (entry.inputs ?? []).filter((input: Bag) => input.name === name).map((input: Bag) => ({ entry, input }))
  );

function iconBox(input: Bag): Box {
  const [x, y] = String(input.options.position).split(':').map(Number);
  const [width] = String(input.options.scale).split(':').map(Number);

  return { left: x, top: y, right: x + width, bottom: y + width };
}

describe.each(TEMPLATES)('%s: the corner mark and the header', (template) => {
  describe.each(MARKS)('at $label position', ({ mark }) => {
    // The mark is drawn `width` px wide; a square mark is as tall, a wide one shorter.
    const markBox = {
      left: mark.position[0],
      top: mark.position[1],
      right: mark.position[0] + mark.width,
      bottom: mark.position[1] + mark.width,
    };
    const meets = (box: Box) =>
      box.left < markBox.right && box.right > markBox.left && box.top < markBox.bottom && box.bottom > markBox.top;

    it('starts the header copy one gutter right of the mark, in every compare and walkthrough section', async () => {
      const headers = inputsNamed(expanded(walkthrough, mark, template), 'header');

      expect(headers.map(({ entry }) => entry.name)).toEqual(['compare_desktop', 'compare_tour']);

      for (const { input } of headers) {
        const runs = await textBoxes(input);

        expect(runs.length).toBeGreaterThan(0);
        expect(Math.min(...runs.map((run) => run.left))).toBeGreaterThanOrEqual(markBox.right + GUTTER);
        expect(runs.filter(meets)).toEqual([]);
      }
    });

    it('clears the mark in the portrait-captures frame too', async () => {
      const phone = { ...content, viewports: [{ ...content.viewports[0], orientation: 'portrait' }] };
      const [{ input }] = inputsNamed(expanded(phone, mark, template), 'header');
      const runs = await textBoxes(input);

      expect(input.options.position).toBe('24:8');
      expect(input.width).toBe(76 + 236 - 24);
      expect(runs.length).toBeGreaterThan(0);
      expect(Math.min(...runs.map((run) => run.left))).toBeGreaterThanOrEqual(markBox.right + GUTTER);
      expect(runs.filter(meets)).toEqual([]);
    });

    it('keeps the right end of the header line where it was', () => {
      const plain = inputsNamed(expanded(content, null, template), 'header')[0].input;
      const marked = inputsNamed(expanded(content, mark, template), 'header')[0].input;
      const end = (input: Bag) => Number(String(input.options.position).split(':')[0]) + input.width;

      expect(end(marked)).toBe(end(plain));
    });

    it('draws no header icon under the mark', () => {
      const icons = inputsNamed(expanded(walkthrough, mark, template), 'header_icon');

      expect(icons.map(({ input }) => iconBox(input)).filter(meets)).toEqual([]);
    });
  });

  it('keeps the header and its icon in place without a mark', () => {
    const out = expanded(walkthrough, null, template);

    expect(inputsNamed(out, 'header_icon').length).toBe(2);
    for (const { input } of inputsNamed(out, 'header')) {
      expect(input.width).toBe(1172);
      expect(input.css).not.toContain('border-left');
    }
  });
});

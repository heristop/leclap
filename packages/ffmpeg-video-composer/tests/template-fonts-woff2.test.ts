import 'reflect-metadata';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fontFormatOf, type TemplateFontError } from '@/core/html/template-fonts';
import { loadTemplateFonts, registerWoff2Decoder, toSfnt, toSfntAsync } from '@/core/html/template-font-load';
import { decodeWoff2 } from '@/services/html-node/woff2-node';
import { loadTemplateFaces } from '@/editor/managers/template-font-stage';
import { validateTemplateFonts } from '@/services/template-fonts-validation';
import { templateFontErrors } from '@/services/html-node/template-fonts-node';
import type AbstractFilesystem from '@/platform/filesystem/AbstractFilesystem';

// Righteous (OFL) as TrueType and as the WOFF2 wawoff2 made from it (tests/fixtures/fonts).
const fonts = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/fonts');
const read = (file: string): Uint8Array => new Uint8Array(fs.readFileSync(path.join(fonts, file)));
const TTF = read('Righteous.ttf');
const WOFF2 = read('Righteous.woff2');
const kitFonts = path.resolve(fonts, '../../../../leclap-creative-kit/src/library/fonts');

// A font dir holding the given files, for the Node check that opens them the way a render does.
function fontDir(files: Record<string, Uint8Array>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'woff2-fonts-'));

  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), data);

  return dir;
}

const BRAND = { global: { fonts: [{ family: 'Brand', src: 'Brand.woff2' }] } };

async function failure(promise: Promise<unknown>): Promise<TemplateFontError> {
  try {
    await promise;
  } catch (error) {
    return error as TemplateFontError;
  }
  throw new Error('expected a failure');
}

function counts(sfnt: Uint8Array): { glyphs: number; unitsPerEm: number } {
  const view = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength);
  const tables = new Map(
    Array.from({ length: view.getUint16(4) }, (_, index) => {
      const at = 12 + index * 16;

      return [String.fromCodePoint(sfnt[at], sfnt[at + 1], sfnt[at + 2], sfnt[at + 3]), view.getUint32(at + 8)];
    })
  );

  return {
    glyphs: view.getUint16((tables.get('maxp') ?? 0) + 4),
    unitsPerEm: view.getUint16((tables.get('head') ?? 0) + 18),
  };
}

describe('WOFF2 without a decoder', () => {
  it('still refuses WOFF2, sync and async', async () => {
    expect(() => toSfnt(WOFF2)).toThrow(/WOFF2/);
    expect((await failure(toSfntAsync(WOFF2))).code).toBe('font_woff2_unsupported');
  });

  it('keeps the descriptor rule that refuses a .woff2 src', () => {
    const errors = validateTemplateFonts({ global: { fonts: [{ family: 'Brand', src: 'Brand.woff2' }] } });

    expect(errors.map((error) => error.code)).toEqual(['font_woff2_unsupported']);
  });

  it('leaves a .woff2 file to the descriptor rule in the Node check', async () => {
    const fontDirs = [fontDir({ 'Brand.woff2': WOFF2 })];

    expect(await templateFontErrors(BRAND, { fontDirs })).toEqual([]);
  });
});

describe('WOFF2 with the Node decoder', () => {
  // The decoder is process-wide: registered only once the refusals above have run.
  beforeAll(() => registerWoff2Decoder(decodeWoff2));

  it('decodes a WOFF2 face to the same sfnt shape as its TTF', async () => {
    const out = await toSfntAsync(WOFF2);

    expect(fontFormatOf(out)).toBe('ttf');
    expect(counts(out)).toEqual(counts(TTF));
    expect(counts(out).glyphs).toBeGreaterThan(0);
  });

  it('decodes several faces at once, each to its own valid sfnt', async () => {
    const { compress } = (await import('wawoff2')) as unknown as {
      compress: (ttf: Uint8Array) => Promise<Uint8Array>;
    };
    const ttfs = [
      TTF,
      ...['Anton.ttf', 'BebasNeue.ttf'].map((file) => new Uint8Array(fs.readFileSync(path.join(kitFonts, file)))),
    ];
    const woff2s: Uint8Array[] = [];

    // One at a time, each copied off the shared WebAssembly heap before the next call.
    for (const ttf of ttfs) woff2s.push(new Uint8Array(await compress(ttf)));

    const decoded = await Promise.all(woff2s.map((woff2) => decodeWoff2(woff2)));

    for (const [index, sfnt] of decoded.entries()) {
      expect(fontFormatOf(sfnt), `face ${index}`).toBe('ttf');
      expect(counts(sfnt), `face ${index}`).toEqual(counts(ttfs[index]));
    }
  });

  it('passes TrueType through and keeps the sync path refusing WOFF2', async () => {
    expect(await toSfntAsync(TTF)).toBe(TTF);
    expect(() => toSfnt(WOFF2)).toThrow(/WOFF2/);
  });

  it('reports a corrupt WOFF2 file by name', async () => {
    const error = await failure(
      loadTemplateFonts([{ family: 'Brand', src: 'fonts/Brand.woff2' }], async () => WOFF2.slice(0, 200))
    );

    expect(error.code).toBe('font_unreadable');
    expect(error.message).toContain('fonts/Brand.woff2');
  });

  it('no longer refuses a .woff2 src in the descriptor', () => {
    expect(validateTemplateFonts({ global: { fonts: [{ family: 'Brand', src: 'Brand.woff2' }] } })).toEqual([]);
  });

  it('opens a .woff2 file in the Node check: usable passes, a damaged one is font_unreadable', async () => {
    const good = await templateFontErrors(BRAND, { fontDirs: [fontDir({ 'Brand.woff2': WOFF2 })] });
    const bad = await templateFontErrors(BRAND, { fontDirs: [fontDir({ 'Brand.woff2': WOFF2.slice(0, 200) })] });

    expect(good).toEqual([]);
    expect(bad.map((error) => error.code)).toEqual(['font_unreadable']);
  });

  it('resolves a WOFF2 face for drawn text', async () => {
    const global = { fonts: [{ family: 'Brand', src: 'Brand.woff2' }] };
    const filesystem = { readTemplateFont: vi.fn(async () => WOFF2) } as unknown as AbstractFilesystem;
    const segment = { templateFaces: [] as unknown[] };

    const faces = await loadTemplateFaces({ descriptor: { global } } as never, filesystem, segment as never);

    expect(faces.map((face) => face.family)).toEqual(['Brand']);
    expect(fontFormatOf(faces[0].data)).toBe('ttf');
    expect(faces[0].file).toMatch(/^template-[0-9a-f]{16}\.ttf$/);
    expect(segment.templateFaces).toHaveLength(1);
  });
});

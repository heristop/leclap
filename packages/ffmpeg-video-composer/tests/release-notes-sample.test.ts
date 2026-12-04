import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import { expandSectionsSafe } from '@/core/expand-sections';
import { TemplateValidator } from '@/services/TemplateValidator';
import type { QcFinding, QcReport } from '@/core/qc/types';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

// The release-notes example: one template, a repeat over `changes` whose sections are gated per item on `kind`, a
// `detail` line gated on the item, and a codename line gated on a field. Section and element `$when`, end to end.

type Bag = Record<string, unknown>;
type Change = { kind: string; title: string; detail?: string };

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(here, '../../../examples/motion-design');
const buildDir = testBuildDir('release-notes-sample');

afterAll(() => {
  fs.rmSync(buildDir, { recursive: true, force: true });
});

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as T;
}

const template = readJson<TemplateDescriptor>('release-notes.json');
const content = readJson<{ codename: string; changes: Change[] }>('release-notes.content.json');

function sectionsFor(values: Bag): Bag[] {
  const result = expandSectionsSafe(template, values);

  expect(result.ok).toBe(true);

  return result.ok ? (result.data as unknown as { sections: Bag[] }).sections : [];
}

function cards(sections: Bag[]): Bag[] {
  return sections.filter((section) => String(section.name).startsWith('change_'));
}

function kindOf(card: Bag): string {
  return String(card.name).replace(/^change_\d+_?/, '');
}

function texts(section: Bag): string[] {
  return ((section.filters ?? []) as Bag[]).map((filter) => JSON.stringify((filter.values as Bag).text));
}

describe('release-notes sample', () => {
  it('validates with no content: every branch kept, no errors', () => {
    const report = new TemplateValidator().validateTemplate(template);

    expect(report.errors ?? []).toEqual([]);
  });

  it('draws one card per change, of its kind, and none for a kind no change has', () => {
    const drawn = cards(sectionsFor(content));

    expect(drawn.map(kindOf)).toEqual(content.changes.map((change) => change.kind));
    expect(drawn.map(kindOf)).not.toContain('breaking');
    expect(drawn.every((card) => card.$when === undefined)).toBe(true);
  });

  it('puts the codename line on the title card only when a codename is set', () => {
    const withCodename = sectionsFor(content).find((section) => section.name === 'title') as Bag;
    const without = sectionsFor({ ...content, codename: '' }).find((section) => section.name === 'title') as Bag;

    expect(texts(withCodename)).toHaveLength(4);
    expect(texts(without)).toHaveLength(3);
    expect(texts(without).join('')).not.toContain('codename');
  });

  it('draws a detail line only on an item that has one', () => {
    const drawn = cards(sectionsFor(content));

    for (const [index, change] of content.changes.entries()) {
      expect(texts(drawn[index])).toHaveLength(change.detail ? 3 : 2);
    }

    expect(content.changes.some((change) => !change.detail)).toBe(true);
  });

  it('draws a breaking card once a change is breaking', () => {
    const changes = [...content.changes, { kind: 'breaking', title: 'Gates need declared names' }];
    const drawn = cards(sectionsFor({ ...content, changes }));

    expect(drawn.map(kindOf)).toEqual(changes.map((change) => change.kind));
    expect(drawn.filter((card) => kindOf(card) === 'breaking')).toHaveLength(1);
    expect(texts(drawn.at(-1) as Bag)).toHaveLength(2);
  });

  it('renders the content: QC passes and the length is the cards added up', async () => {
    const captured: { qc?: QcReport } = {};
    const config = {
      buildDir,
      assetsDir: path.resolve(here, '../../leclap-creative-kit/src/library'),
      currentLocale: 'en',
      audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
      videoConfig: { orientation: 'landscape', scale: '1280:720' },
      fields: content,
      userVideoPaths: {},
      qc: { content: true },
    } as unknown as ProjectConfig;

    const output = await compile(config, template, { onQc: (report) => (captured.qc = report) });
    const find = (name: string): QcFinding | undefined => captured.qc?.findings.find((f) => f.check === name);
    // 2.6 s title + 2.2 s per change + 2 s outro
    const expected = 2.6 + 2.2 * content.changes.length + 2;

    expect(output).not.toBeNull();
    expect(captured.qc?.findings.filter((finding) => finding.status === 'fail')).toEqual([]);
    expect(find('duration')).toMatchObject({ status: 'pass' });
    expect(Number(find('duration')?.value)).toBeCloseTo(expected, 0);
    expect(expected).toBeLessThan(25);
  }, 240000);
});

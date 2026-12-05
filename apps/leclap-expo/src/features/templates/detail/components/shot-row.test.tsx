import React, { act } from 'react';
import type * as ReactModule from 'react';
import type * as ReactNativeModule from 'react-native';
import i18n from '@/src/i18n';
import { ShotRow } from './shot-row';
import { buildCatalog } from '@/src/templates/catalog';
import type { Project, Section } from '@/src/types';

// Runs under jest, but the app's type program uses vitest globals, so the few jest members used are declared.
declare const jest: {
  mock(moduleName: string, factory: () => unknown): void;
  requireActual<T>(moduleName: string): T;
};

jest.mock('@/src/components/ui/Icon', () => ({ Icon: () => null }));
// The real one animates through reanimated worklets, which have no native module under jest.
jest.mock('@/src/components/kinetic/pressable-scale', () => {
  const { createElement } = require('react') as typeof ReactModule;
  const { View: MockView } = require('react-native') as typeof ReactNativeModule;

  return { PressableScale: (props: object) => createElement(MockView, props) };
});

interface TestNode {
  props: Record<string, any>;
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[];
}
interface Tree {
  root: TestNode;
  toJSON: () => unknown;
}
const { create } = jest.requireActual<{ create: (element: React.ReactElement) => Tree }>('react-test-renderer');

const fc = buildCatalog([]).find((t) => t.id === 'fast-curious')!;
const sectionOf = (name: string): Section => fc.content.sections!.find((s) => s.name === name)!;
const project = (over: Partial<Project> = {}): Project =>
  ({ id: 'p', formData: {}, recordedVideos: {}, ...over }) as unknown as Project;

async function render(section: Section, p: Project) {
  let tree!: Tree;
  await act(async () => {
    tree = create(
      <ShotRow
        section={section}
        project={p}
        template={fc}
        index={1}
        vars={{}}
        onPress={() => {}}
        onPreview={() => {}}
      />
    );
  });

  return JSON.stringify(tree.toJSON());
}

describe('ShotRow optional tag', () => {
  beforeEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });

  it('tags an unfilmed optional clip as left out', async () => {
    const out = await render(sectionOf('video_3'), project());

    expect(out).toContain('Left out');
  });

  it('tags a filmed optional clip as optional', async () => {
    const out = await render(
      sectionOf('video_3'),
      project({ recordedVideos: { video_3: { path: '/c.mp4' } } as never })
    );

    expect(out).toContain('Optional');
    expect(out).not.toContain('Left out');
  });

  it('offers no preview for a clip whose recording entry is empty, like the shot status', async () => {
    const out = await render(sectionOf('video_2'), project({ recordedVideos: { video_2: null } as never }));

    expect(out).not.toContain('Preview');
  });

  it('offers a preview for a recorded clip', async () => {
    const out = await render(
      sectionOf('video_2'),
      project({ recordedVideos: { video_2: { path: '/c.mp4' } } as never })
    );

    expect(out).toContain('Preview');
  });

  it('leaves a required clip untagged', async () => {
    const out = await render(sectionOf('video_2'), project());

    expect(out).not.toContain('Optional');
    expect(out).not.toContain('Left out');
  });
});

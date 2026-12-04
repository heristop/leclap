import React, { act } from 'react';
import i18n from '@/src/i18n';
import { PartToggles } from './part-toggles';
import { buildCatalog } from '@/src/templates/catalog';
import type { Project } from '@/src/types';

// Runs under jest, but the app's type program uses vitest globals, so the few jest members used are declared.
declare const jest: {
  requireActual<T>(moduleName: string): T;
};

// Minimal structural view of react-test-renderer (no RN testing library is installed).
interface TestNode {
  type: unknown;
  children: (TestNode | string)[];
  props: Record<string, any>;
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[];
}
interface Tree {
  root: TestNode;
  toJSON: () => unknown;
}
const { create } = jest.requireActual<{ create: (element: React.ReactElement) => Tree }>('react-test-renderer');

const fc = buildCatalog([]).find((t) => t.id === 'fast-curious')!;
const project = (over: Partial<Project> = {}): Project =>
  ({ id: 'p', formData: {}, recordedVideos: {}, ...over }) as unknown as Project;
const filmed = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, { path: `/${name}.mp4` }])) as unknown as Project['recordedVideos'];

const texts = (tree: Tree): string => JSON.stringify(tree.toJSON());
const switches = (tree: Tree) =>
  tree.root.findAll((n) => n.props.accessibilityRole === 'switch' && typeof n.props.onValueChange === 'function');
const switchLabelled = (tree: Tree, label: string) => switches(tree).find((n) => n.props.accessibilityLabel === label)!;

const recorder = () => {
  const calls: string[][] = [];

  return {
    calls,
    onChange: (field: string, value: string) => {
      calls.push([field, value]);
    },
  };
};

async function render(p: Project, onChange: (field: string, value: string) => void = recorder().onChange) {
  let tree!: Tree;
  await act(async () => {
    tree = create(<PartToggles template={fc} project={p} onChange={onChange} />);
  });

  return tree;
}

describe('PartToggles', () => {
  beforeEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });

  it('renders one switch per toggle, labelled by the template, and writes off', async () => {
    const { calls, onChange } = recorder();
    const tree = await render(project({ recordedVideos: filmed('video_3') }), onChange);

    expect(texts(tree)).toContain('Parts');
    expect(texts(tree)).toContain('Include round 3');
    expect(switches(tree)).toHaveLength(3);

    const round3 = switchLabelled(tree, 'Include round 3');
    expect(round3.props.value).toBe(true);
    expect(round3.props.disabled).toBeFalsy();
    expect(round3.props.accessibilityHint).toBe('Included');

    await act(async () => {
      round3.props.onValueChange(false);
    });
    expect(calls).toEqual([['round_3', 'off']]);
  });

  it('writes on when a part is switched back on', async () => {
    const { calls, onChange } = recorder();
    const tree = await render(project({ formData: { end_card: 'off' } }), onChange);
    const endCard = switchLabelled(tree, 'Include the end card');

    expect(endCard.props.value).toBe(false);
    await act(async () => {
      endCard.props.onValueChange(true);
    });
    expect(calls).toEqual([['end_card', 'on']]);
  });

  it('shows a toggle whose optional clip is unfilmed as left out and disabled, with the cue', async () => {
    const tree = await render(project());
    const round3 = switchLabelled(tree, 'Include round 3');

    expect(round3.props.value).toBe(false);
    expect(round3.props.disabled).toBe(true);
    expect(round3.props.accessibilityHint).toBe('Left out. Film its clip to include it');
    expect(texts(tree)).toContain('Film its clip to include it');
  });

  it('reads a blank answer as the default', async () => {
    const tree = await render(project({ formData: { end_card: '' } }));

    expect(switchLabelled(tree, 'Include the end card').props.value).toBe(true);
  });

  it('labels the switches in the app language', async () => {
    await act(async () => {
      await i18n.changeLanguage('fr');
    });
    const tree = await render(project({ recordedVideos: filmed('video_3') }));

    expect(switchLabelled(tree, 'Inclure la manche 3').props.accessibilityHint).toBe('Inclus');
    expect(texts(tree)).toContain('Parties');
  });

  it('renders nothing for a template without toggles', async () => {
    const plain = buildCatalog([]).find((t) => t.id === 'app-tutorial')!;
    let tree!: Tree;
    await act(async () => {
      tree = create(<PartToggles template={plain} project={project()} onChange={recorder().onChange} />);
    });

    expect(tree.toJSON()).toBeNull();
  });
});

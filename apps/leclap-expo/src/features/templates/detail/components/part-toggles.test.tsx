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
// The press target of a part is its whole row, which carries the switch role; the Switch inside is decoration.
const rows = (tree: Tree) =>
  tree.root.findAll((n) => n.props.accessibilityRole === 'switch' && typeof n.props.onPress === 'function');
const rowLabelled = (tree: Tree, label: string) => rows(tree).find((n) => n.props.accessibilityLabel === label)!;
const checked = (row: TestNode) => row.props.accessibilityState.checked;
const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : Object.assign({}, style);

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

  it('renders one switch row per toggle, labelled by the template, and writes off on a press anywhere on it', async () => {
    const { calls, onChange } = recorder();
    const tree = await render(project({ recordedVideos: filmed('video_3') }), onChange);

    expect(texts(tree)).toContain('Parts');
    expect(texts(tree)).toContain('Include round 3');
    expect(rows(tree)).toHaveLength(3);

    const round3 = rowLabelled(tree, 'Include round 3');
    expect(checked(round3)).toBe(true);
    expect(round3.props.disabled).toBeFalsy();
    // The state is announced through accessibilityState; the hint carries only a cue, and there is none here.
    expect(round3.props.accessibilityHint).toBeUndefined();
    expect(Number(flat(round3.props.style).minHeight)).toBeGreaterThanOrEqual(44);
    expect(tree.root.findAll((n) => typeof n.props.onValueChange === 'function')).toHaveLength(0);

    await act(async () => {
      round3.props.onPress();
    });
    expect(calls).toEqual([['round_3', 'off']]);
  });

  it('writes on when a part is switched back on', async () => {
    const { calls, onChange } = recorder();
    const tree = await render(project({ formData: { end_card: 'off' } }), onChange);
    const endCard = rowLabelled(tree, 'Include the end card');

    expect(checked(endCard)).toBe(false);
    await act(async () => {
      endCard.props.onPress();
    });
    expect(calls).toEqual([['end_card', 'on']]);
  });

  it('shows a toggle whose optional clip is unfilmed as left out and disabled, with the cue', async () => {
    const tree = await render(project());
    const round3 = rowLabelled(tree, 'Include round 3');

    expect(checked(round3)).toBe(false);
    expect(round3.props.disabled).toBe(true);
    expect(round3.props.accessibilityState.disabled).toBe(true);
    expect(round3.props.accessibilityHint).toBe('Film its clip to include it');
    expect(texts(tree)).toContain('Film its clip to include it');
  });

  it('reads a blank answer as the default', async () => {
    const tree = await render(project({ formData: { end_card: '' } }));

    expect(checked(rowLabelled(tree, 'Include the end card'))).toBe(true);
  });

  it('labels the switches in the app language', async () => {
    await act(async () => {
      await i18n.changeLanguage('fr');
    });
    const tree = await render(project({ recordedVideos: filmed('video_3') }));

    expect(rowLabelled(tree, 'Inclure la manche 3')).toBeDefined();
    expect(texts(tree)).toContain('Parties');
    expect(texts(tree)).toContain('Inclus');
  });

  it('shows no switch for an on/off field without a default: the render would leave its part out unanswered', async () => {
    const descriptor = structuredClone(fc.authored ?? fc.content) as unknown as {
      global: { fields: Record<string, Record<string, unknown>> };
    };
    delete descriptor.global.fields.end_card.default;
    const bare = { ...fc, authored: descriptor, content: descriptor } as unknown as typeof fc;
    let tree!: Tree;
    await act(async () => {
      tree = create(<PartToggles template={bare} project={project()} onChange={recorder().onChange} />);
    });

    expect(rows(tree)).toHaveLength(2);
    expect(rowLabelled(tree, 'Include the end card')).toBeUndefined();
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

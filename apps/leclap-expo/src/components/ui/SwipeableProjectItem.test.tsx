import React, { act } from 'react';
import { Alert } from 'react-native';
import '@/src/i18n';
import SwipeableProjectItem from './SwipeableProjectItem';
import type { Project } from '@/src/types';

// Runs under jest, but the app's type program uses vitest globals, so the few jest members used are declared.
declare const jest: {
  mock(moduleName: string, factory: () => unknown): void;
  fn<T extends (...args: never[]) => unknown>(impl?: T): T;
  requireActual<T>(moduleName: string): T;
  spyOn(target: object, method: string): { mockImplementation(impl: () => void): void };
};

jest.mock('expo-haptics', () => ({
  impactAsync: async () => {},
  notificationAsync: async () => {},
  ImpactFeedbackStyle: { Medium: 'medium' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('@/src/components/ui/Icon', () => ({ Icon: () => null }));

// Minimal structural view of react-test-renderer (no RN testing library is installed); the package's own
// typings are marked deprecated, so the few members used are declared here.
interface TestNode {
  children: (TestNode | string)[];
  props: Record<string, any>;
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[];
}
interface Tree {
  root: TestNode;
}
const { create } = jest.requireActual<{ create: (element: React.ReactElement) => Tree }>('react-test-renderer');

const project = { id: 'p1', name: 'Holiday', status: 'completed', updatedAt: '2026-01-01' } as unknown as Project;

function pressable(root: TestNode, label: string) {
  return root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
}

async function render(onDelete: () => Promise<void>) {
  let tree!: Tree;
  await act(async () => {
    tree = create(<SwipeableProjectItem project={project} onPress={jest.fn()} onDelete={onDelete} />);
  });

  return tree;
}

async function deleteViaTrashAndConfirm(tree: Tree) {
  await act(async () => {
    pressable(tree.root, 'Delete Holiday').props.onPress({ stopPropagation: jest.fn() });
  });
  await act(async () => {
    pressable(tree.root, 'Delete').props.onPress();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('SwipeableProjectItem delete', () => {
  it('opens the confirmation from the trash icon and deletes on confirm', async () => {
    let deletions = 0;
    const tree = await render(async () => {
      deletions += 1;
    });

    expect(pressable(tree.root, 'Delete Holiday')).toBeDefined();
    await act(async () => {
      pressable(tree.root, 'Delete Holiday').props.onPress({ stopPropagation: jest.fn() });
    });
    const texts = tree.root.findAll((n) => typeof n.props.children === 'string').map((n) => n.props.children);
    expect(texts).toContain('Delete video');
    expect(texts).toContain('Ready to view');
    expect(texts).toContain('Are you sure you want to delete "Holiday"? This action cannot be undone.');
    expect(texts).toContain('Cancel');
    await act(async () => {
      pressable(tree.root, 'Delete').props.onPress();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(deletions).toBe(1);
    // The first render loads the swipeable stack cold, which takes several seconds on a loaded CI runner.
  }, 20_000);

  it('tells the user when deletion fails', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const tree = await render(() => Promise.reject(new Error('boom')));

    await deleteViaTrashAndConfirm(tree);

    expect(alert).toHaveBeenCalled();
  });
});

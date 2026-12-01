// Renders the format picker with the real labels of every locale: seven equal tiles, each with its full label
// (no truncation), radio semantics, and the chosen one marked selected.
import React from 'react';
import en from '../../../i18n/locales/en/editor.json';
import fr from '../../../i18n/locales/fr/editor.json';
import de from '../../../i18n/locales/de/editor.json';
import es from '../../../i18n/locales/es/editor.json';
import itLocale from '../../../i18n/locales/it/editor.json';
import pt from '../../../i18n/locales/pt/editor.json';
import { FORMAT_CHOICES } from '../orientationMeta';
import { FormatPicker } from './FormatPicker';

declare const jest: { mock(name: string, factory: () => unknown): void };

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  StyleSheet: { create: <T>(styles: T) => styles },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
jest.mock('@/src/components/ui/Icon', () => ({ Icon: () => null }));
jest.mock('@/src/styles/theme', () => ({
  colors: { textSecondary: '#666', divider: '#ddd', surface: '#fff', primary: '#60f' },
  spacing: { s: 8, m: 12 },
  typography: { smallText: {}, caption: {} },
}));

const LOCALES = { en, fr, de, es, it: itLocale, pt } as const;

type Node = React.ReactElement<Record<string, unknown>>;

// The picker has no hooks of its own (the window size is mocked), so it is called as a function and the element
// tree it returns is walked: no renderer needed.
function elements(node: unknown): Node[] {
  if (!React.isValidElement(node)) return Array.isArray(node) ? node.flatMap(elements) : [];

  const element = node as Node;

  return [element, ...elements(element.props.children)];
}

const render = (labels: Record<string, string>, value: (typeof FORMAT_CHOICES)[number] = 'cinema') =>
  elements(FormatPicker({ label: 'Format', value, labelOf: (format) => labels[format], onChange: () => {} }));

const radios = (tree: Node[]) => tree.filter((node) => node.props.accessibilityRole === 'radio');
const texts = (tree: Node[]) => tree.filter((node) => node.type === 'Text');

describe('FormatPicker', () => {
  it.each(Object.entries(LOCALES))('%s: seven radio tiles with their full labels', (_locale, bundle) => {
    const labels = bundle.orientation as unknown as Record<string, string>;
    const tree = render(labels);

    expect(radios(tree)).toHaveLength(7);

    for (const format of FORMAT_CHOICES) {
      expect(texts(tree).map((text) => text.props.children)).toContain(labels[format]);
    }
  });

  it('marks only the chosen format selected', () => {
    const tree = render(en.orientation as unknown as Record<string, string>, 'feed');
    const selected = radios(tree).filter((node) => (node.props.accessibilityState as { selected: boolean }).selected);

    expect(selected).toHaveLength(1);
    expect(selected[0].props.testID).toBe('format-feed');
  });

  it('lets a label wrap to two lines instead of truncating', () => {
    const tree = render(de.orientation as unknown as Record<string, string>);

    for (const text of texts(tree)) {
      if (text.props.children !== 'Format') expect(text.props.numberOfLines).toBe(2);
    }
  });
});

// The Custom tile's W and H fields: the engine's verdict shown inline, in every locale, from the engine's limits.
import React from 'react';
import en from '../../../i18n/locales/en/editor.json';
import fr from '../../../i18n/locales/fr/editor.json';
import de from '../../../i18n/locales/de/editor.json';
import es from '../../../i18n/locales/es/editor.json';
import itLocale from '../../../i18n/locales/it/editor.json';
import pt from '../../../i18n/locales/pt/editor.json';
import {
  aspectInputError,
  aspectPartsOf,
  aspectPatch,
  buildDescriptor,
  frameKeyOf,
  frameSizeOf,
  toEditorState,
  type PairFocus,
} from '../model/templateEditorModel';
import { authoredFrame } from 'ffmpeg-video-composer/src/core/resolution.ts';
import { authoredOrientation } from 'ffmpeg-video-composer/src/core/platforms.ts';
import { CustomAspectFieldsView } from './custom-aspect-fields';

declare const jest: { mock(name: string, factory: () => unknown): void };

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TextInput: 'TextInput',
  StyleSheet: { create: <T>(styles: T) => styles },
}));
jest.mock('@/src/styles/theme', () => ({
  colors: { textSecondary: '#666', divider: '#ddd', surface: '#fff', text: '#000', error: '#f00' },
  spacing: { xs: 4, s: 8, m: 12 },
  typography: { smallText: {}, body: {} },
}));

type Node = React.ReactElement<Record<string, unknown>>;

function elements(node: unknown): Node[] {
  if (!React.isValidElement(node)) return Array.isArray(node) ? node.flatMap(elements) : [];

  const element = node as Node;

  return [element, ...elements(element.props.children)];
}

const LOCALES = { en, fr, de, es, it: itLocale, pt } as const;

// Interpolates {{max}} like i18next does, which is all the picker's copy needs.
const translator = (bundle: (typeof LOCALES)[keyof typeof LOCALES]) =>
  ((key: string, options?: { max?: number }) => {
    const value = key
      .replace(/^orientation\./, '')
      .split('.')
      .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], bundle.orientation);

    return String(value).replace('{{max}}', String(options?.max));
  }) as never;

const view = (bundle: (typeof LOCALES)[keyof typeof LOCALES], w: string, h: string, pair?: PairFocus) => {
  const error = aspectInputError(w, h)?.code;

  return elements(
    CustomAspectFieldsView({
      t: translator(bundle),
      width: w,
      height: h,
      error,
      onWidth: () => {},
      onHeight: () => {},
      pair,
    })
  );
};

describe('CustomAspectFieldsView', () => {
  it.each(Object.entries(LOCALES))('%s: shows the engine out-of-range rule for 9:1', (_locale, bundle) => {
    const tree = view(bundle, '9', '1');
    const alert = tree.find((node) => node.props.testID === 'aspect-error');

    expect(alert?.props.children).toBe(bundle.orientation.aspectError.aspect_out_of_range);
  });

  it('shows the invalid rule with the engine limit for non-integers', () => {
    const alert = view(en, '1.5', '2').find((node) => node.props.testID === 'aspect-error');

    expect(alert?.props.children).toBe('Use whole numbers from 1 to 1000.');
  });

  it('is quiet for 3:1 and 2:5, and holds the typed numbers', () => {
    for (const [w, h] of [
      ['3', '1'],
      ['2', '5'],
    ]) {
      const tree = view(en, w, h);

      expect(tree.find((node) => node.props.testID === 'aspect-error')).toBeUndefined();
      expect(tree.find((node) => node.props.testID === 'aspect-width')?.props.value).toBe(w);
      expect(tree.find((node) => node.props.testID === 'aspect-height')?.props.value).toBe(h);
    }
  });
});

describe('CustomAspectFieldsView commit and a11y', () => {
  it('routes focus, blur and Done of either field through the pair, so W to H never commits', () => {
    const calls: string[] = [];
    const pair: PairFocus = {
      focus: () => calls.push('focus'),
      blur: () => calls.push('blur'),
      submit: () => calls.push('submit'),
    };
    const tree = view(en, '3', '1', pair);

    for (const id of ['aspect-width', 'aspect-height']) {
      const input = tree.find((node) => node.props.testID === id);

      expect(input?.props.onChangeText).toBeDefined();
      (input?.props.onFocus as (() => void) | undefined)?.();
      (input?.props.onBlur as (() => void) | undefined)?.();
      (input?.props.onSubmitEditing as (() => void) | undefined)?.();
    }

    expect(calls).toEqual(['focus', 'blur', 'submit', 'focus', 'blur', 'submit']);
  });

  it('links the error to both inputs as their accessibility hint', () => {
    const tree = view(en, '9', '1');

    for (const id of ['aspect-width', 'aspect-height']) {
      expect(tree.find((node) => node.props.testID === id)?.props.accessibilityHint).toBe(
        en.orientation.aspectError.aspect_out_of_range
      );
    }

    expect(
      view(en, '3', '1').find((node) => node.props.testID === 'aspect-width')?.props.accessibilityHint
    ).toBeUndefined();
  });
});

describe('custom aspect in the wizard state', () => {
  it('saves valid fields as global.aspect and starts the fields from the saved ratio', () => {
    const state = { ...toEditorState(null), ...aspectPatch('3', '1') };

    expect(state.aspect).toBe('3:1');
    expect(aspectPartsOf(state)).toEqual(['3', '1']);
  });
});

describe('the Expo wizard exports the frame it draws', () => {
  it.each([
    ['3', '1'],
    ['2', '5'],
    ['5', '4'],
    ['4', '5'],
  ])('custom %s:%s: the engine authors in the aspect frame', (w, h) => {
    for (const format of ['landscape', 'feed'] as const) {
      const base = toEditorState(null);
      const state = { ...base, ...aspectPatch(w, h) };
      const [fw, fh] = authoredFrame(authoredOrientation(buildDescriptor(state).global));

      expect(format).toBeTruthy();
      expect({ w: fw, h: fh }).toEqual(frameSizeOf(frameKeyOf(state)));
      expect(buildDescriptor(state).global?.orientation).toBeUndefined();
    }
  });
});

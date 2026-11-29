import { describe, it, expect } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';

// Nested repeats: an inner repeat that keeps the default scope name (`item`) shadows the outer one; a nested list
// of text validates without values; a nested list with no items is reported as empty, not as unknown.

type Bag = Record<string, unknown>;

const rows = (tagItems: Bag) => ({
  rows: {
    type: 'list',
    items: { type: 'object', properties: { title: { type: 'text' }, tags: { type: 'list', items: tagItems } } },
  },
});
const inner = (repeat: Bag, text: string): Bag => ({
  name: 't',
  repeat,
  type: 'color_background',
  options: { duration: 1, backgroundColor: '#000000' },
  filters: [{ type: 'drawtext', values: { text } }],
});
const template = (tagItems: Bag, repeat: Bag, text: string): Bag => ({
  global: { orientation: 'landscape', fields: rows(tagItems) },
  sections: [{ type: 'partial', repeat: { over: 'rows' }, sections: [inner(repeat, text)] }],
});
const tagObject = { type: 'object', properties: { label: { type: 'text' }, title: { type: 'text' } } };

function texts(descriptor: Bag, values?: Bag): string[] | string {
  const result = expandSectionsSafe(descriptor, values);

  if (!result.ok) return result.error.code;

  return ((result.data as Bag).sections as Bag[]).map(
    (section) => (((section.filters as Bag[])[0] as Bag).values as Bag).text as string
  );
}

const values = {
  rows: [
    {
      title: 'A',
      tags: [
        { label: 'a1', title: 'tagA1' },
        { label: 'a2', title: 'tagA2' },
      ],
    },
    { title: 'B', tags: [{ label: 'b1', title: 'tagB1' }] },
  ],
};

describe('an inner repeat that keeps the default scope name', () => {
  it('reads its own item and index, not the outer ones', () => {
    expect(texts(template(tagObject, { over: 'item.tags' }, '{{ item.label }} #{{ item.index }}'), values)).toEqual([
      'a1 #0',
      'a2 #1',
      'b1 #0',
    ]);
  });

  it('reads its own value of a key both items have', () => {
    expect(texts(template(tagObject, { over: 'item.tags' }, '{{ item.title }}'), values)).toEqual([
      'tagA1',
      'tagA2',
      'tagB1',
    ]);
  });

  it('places its own text item whole', () => {
    const textValues = { rows: [{ title: 'A', tags: ['a1', 'a2'] }] };

    expect(texts(template({ type: 'text' }, { over: 'item.tags' }, '{{ item }}'), textValues)).toEqual(['a1', 'a2']);
  });
});

describe('validating without values', () => {
  it('expands a nested list of text to one copy that keeps its placeholder', () => {
    expect(texts(template({ type: 'text' }, { over: 'item.tags', as: 'tag' }, '{{ tag }}'))).toEqual(['{{ tag }}']);
  });

  it('keeps {{ item }} of a top-level list of text in a text slot', () => {
    const words = {
      global: { fields: { words: { type: 'list', items: { type: 'text' } } } },
      sections: [inner({ over: 'words' }, '{{ item }}')],
    };

    expect(texts(words)).toEqual(['{{ item }}']);
  });
});

describe('a nested list with no items', () => {
  it('is reported as repeat_empty', () => {
    expect(
      texts(template(tagObject, { over: 'item.tags', as: 'tag' }, '{{ tag.label }}'), { rows: [{ title: 'A' }] })
    ).toBe('repeat_empty');
  });

  it('a name no scope or field declares is still repeat_unknown_list', () => {
    expect(texts(template(tagObject, { over: 'other.tags', as: 'tag' }, '{{ tag.label }}'), values)).toBe(
      'repeat_unknown_list'
    );
  });
});

import { describe, expect, it } from 'vitest';
import { centredCard, mostlyVisible, nextPreview, previewMode, shownPreview } from './use-case-preview.logic';

describe('previewMode', () => {
  const hovering = { reducedMotion: false, saveData: false, hover: true };

  it('follows the pointer where one hovers', () => {
    expect(previewMode(hovering)).toBe('pointer');
  });

  it('follows the scroll on a touch screen', () => {
    expect(previewMode({ ...hovering, hover: false })).toBe('scroll');
  });

  it('never plays for a visitor who asked for less motion', () => {
    expect(previewMode({ ...hovering, reducedMotion: true })).toBe('off');
    expect(previewMode({ reducedMotion: true, saveData: false, hover: false })).toBe('off');
  });

  it('never fetches a preview under Save-Data', () => {
    expect(previewMode({ ...hovering, saveData: true })).toBe('off');
    expect(previewMode({ reducedMotion: false, saveData: true, hover: false })).toBe('off');
  });
});

describe('nextPreview', () => {
  const order = ['promo', 'listing', 'speaker', 'captions'];

  it('plays nothing when no card is mostly in view', () => {
    expect(nextPreview(order, new Set(), 'promo')).toBeNull();
  });

  it('starts on the first card in view', () => {
    expect(nextPreview(order, new Set(['speaker', 'listing']), null)).toBe('listing');
  });

  it('hands over to the next card in view, one at a time', () => {
    expect(nextPreview(order, new Set(['listing', 'speaker']), 'listing')).toBe('speaker');
  });

  it('wraps back to the first card in view', () => {
    expect(nextPreview(order, new Set(['listing', 'speaker']), 'speaker')).toBe('listing');
  });

  it('keeps a lone card playing', () => {
    expect(nextPreview(order, new Set(['captions']), 'captions')).toBe('captions');
  });

  it('moves on from a card that scrolled away to the first one after it', () => {
    expect(nextPreview(order, new Set(['promo', 'captions']), 'listing')).toBe('captions');
    expect(nextPreview(order, new Set(['promo']), 'captions')).toBe('promo');
  });
});

describe('mostlyVisible', () => {
  it('adds a card that crossed into view and drops one that left', () => {
    const seen = mostlyVisible(new Set(['promo']), [
      { id: 'listing', visible: true },
      { id: 'promo', visible: false },
    ]);

    expect([...seen]).toEqual(['listing']);
  });

  it('leaves the previous set untouched', () => {
    const before = new Set(['promo']);

    mostlyVisible(before, [{ id: 'promo', visible: false }]);

    expect([...before]).toEqual(['promo']);
  });
});

describe('shownPreview', () => {
  it('plays the card the visitor holds over the turn, and the turn once they let go', () => {
    expect(shownPreview('listing', 'promo')).toBe('listing');
    expect(shownPreview(null, 'promo')).toBe('promo');
    expect(shownPreview(null, null)).toBeNull();
  });
});

describe('centredCard', () => {
  const strip = { left: 0, width: 390 };

  it('names no card in an empty strip', () => {
    expect(centredCard([], strip)).toBeNull();
  });

  it("names the card whose centre is nearest the strip's", () => {
    const cards = [
      { id: 'evidence', left: -324, width: 328 },
      { id: 'promo', left: 16, width: 328 },
      { id: 'formats', left: 356, width: 328 },
    ];

    expect(centredCard(cards, strip)).toBe('promo');
  });

  it("keeps the first card at the strip's start, where it cannot reach the centre", () => {
    const cards = [
      { id: 'evidence', left: 16, width: 328 },
      { id: 'promo', left: 356, width: 328 },
    ];

    expect(centredCard(cards, strip)).toBe('evidence');
  });

  it('names the earlier of two equally near cards', () => {
    const cards = [
      { id: 'evidence', left: 0, width: 100 },
      { id: 'promo', left: 290, width: 100 },
    ];

    expect(centredCard(cards, strip)).toBe('evidence');
  });
});

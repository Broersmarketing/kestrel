import { canvasMeasure, estimateMeasure, fontFor } from './prims';
import type { PrimTheme } from './prims';
import { makeCtx } from './test-utils';

describe('fontFor', () => {
  it('leaves the theme font alone for plain text and only swaps the size when asked', () => {
    expect(fontFor('400 11px system-ui, sans-serif', undefined, false)).toBe('400 11px system-ui, sans-serif');
    expect(fontFor('400 11px system-ui, sans-serif', 13, undefined)).toBe('400 13px system-ui, sans-serif');
  });

  it('replaces the weight of the theme font for bold text, so that the canvas accepts it', () => {
    // Two weights ("600 400 11px …") are not a font: a canvas ignores the assignment altogether.
    expect(fontFor('400 11px system-ui, sans-serif', undefined, true)).toBe('600 11px system-ui, sans-serif');
    expect(fontFor('400 11px system-ui, sans-serif', 12, true)).toBe('600 12px system-ui, sans-serif');
    expect(fontFor('11px sans-serif', undefined, true)).toBe('600 11px sans-serif');
    expect(fontFor('bold 11px sans-serif', undefined, true)).toBe('600 11px sans-serif');
    expect(fontFor('italic 500 11px/1.2 "JetBrains Mono", monospace', 14, true)).toBe('italic 600 14px/1.2 "JetBrains Mono", monospace');
    expect(fontFor('sans-serif', undefined, true)).toBe('600 sans-serif');
  });
});

describe('measuring text', () => {
  const theme: PrimTheme = { background: '#000', text: '#fff', font: '400 11px system-ui, sans-serif' };

  it('measures in the font the text is painted in', () => {
    const fake = makeCtx();
    const measure = canvasMeasure(fake.ctx, theme);
    // The fake canvas answers 6 px a character.
    expect(measure('Price', 12, true)).toBe(30);
    expect(fake.assigned('font')).toEqual(['600 12px system-ui, sans-serif']);
    expect(fake.depth()).toBe(0);
  });

  it('remembers painted widths for when there is no canvas, per size and weight', () => {
    const text = 'A heading measured on a canvas';
    const estimate = estimateMeasure(theme);
    // Not painted yet: a guess from the number of characters (0.6 of the size each).
    expect(estimate(text, 11, true)).toBeCloseTo(text.length * 6.6, 6);
    canvasMeasure(makeCtx().ctx, theme)(text, 11, true);
    expect(estimate(text, 11, true)).toBe(text.length * 6);
    expect(estimate(text, undefined, true)).toBe(text.length * 6);
    // Another weight or size was not painted.
    expect(estimate(text, 11, false)).toBeCloseTo(text.length * 6.6, 6);
    expect(estimate(text, 14, true)).toBeCloseTo(text.length * 8.4, 6);
  });
});

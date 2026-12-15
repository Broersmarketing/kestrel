import { pictureId } from '../chart/drawings/images';
import { MAX_DRAWING_TEXT, MAX_IMAGE_SIZE, MAX_PATTERN_BARS, MIN_IMAGE_SIZE } from '../chart/drawings/types';
import { sanitizeDrawing } from './sanitize';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);
vi.mock('../indicators', async () => (await import('./testing/fakeIndicators')).fakeIndicatorsModule);

const STYLE = { color: '#4f8ff7', lineWidth: 2, lineStyle: 'solid' };
const ONE = [{ time: 1_000, price: 10 }];
const TWO = [...ONE, { time: 2_000, price: 20 }];

describe('sanitizeDrawing: the fields of the newer tools', () => {
  it('never stores a measurement or a zoom box', () => {
    expect(sanitizeDrawing({ id: 'm', type: 'measure', points: TWO, ...STYLE })).toBeNull();
    expect(sanitizeDrawing({ id: 'z', type: 'zoomArea', points: TWO, ...STYLE })).toBeNull();
  });

  it('keeps the picture id and the size of an image, and nothing that is not one', () => {
    const id = pictureId('data:image/png;base64,AAAA');
    expect(sanitizeDrawing({ id: 'i', type: 'image', points: ONE, ...STYLE, image: id, size: 300.4 })).toMatchObject({ image: id, size: 300 });
    const small = sanitizeDrawing({ id: 'i', type: 'image', points: ONE, ...STYLE, image: id, size: 1 });
    const large = sanitizeDrawing({ id: 'i', type: 'image', points: ONE, ...STYLE, image: id, size: 1e9 });
    expect(small?.size).toBe(MIN_IMAGE_SIZE);
    expect(large?.size).toBe(MAX_IMAGE_SIZE);
    // Picture data, a web address or a script never ends up in a drawing.
    for (const image of ['data:image/png;base64,AAAA', 'https://example.com/a.png', 'javascript:alert(1)', 7, null]) {
      const clean = sanitizeDrawing({ id: 'i', type: 'image', points: ONE, ...STYLE, image, size: 'wide' });
      expect(clean).not.toBeNull();
      expect(clean).not.toHaveProperty('image');
      expect(clean).not.toHaveProperty('size');
    }
    // Only an image has a picture.
    expect(sanitizeDrawing({ id: 't', type: 'trendline', points: TWO, ...STYLE, image: id, size: 300 })).not.toHaveProperty('image');
  });

  it('keeps the link of a post in one spelling and drops anything else', () => {
    const post = (link: unknown) => sanitizeDrawing({ id: 'p', type: 'post', points: ONE, ...STYLE, text: '', link });
    expect(post('twitter.com/jack/status/20?s=46')?.link).toBe('https://x.com/jack/status/20');
    expect(post('https://example.com/jack/status/20')).not.toHaveProperty('link');
    expect(post('javascript:alert(1)')).not.toHaveProperty('link');
    expect(post(20)).not.toHaveProperty('link');
    expect(sanitizeDrawing({ id: 'n', type: 'note', points: ONE, ...STYLE, text: 'x', link: 'https://x.com/jack/status/20' })).not.toHaveProperty('link');
  });

  it('keeps the copied bars of a bars pattern: whole bars, finite numbers, at most the limit', () => {
    const pattern = (bars: unknown) => sanitizeDrawing({ id: 'b', type: 'barsPattern', points: TWO, ...STYLE, bars });
    expect(pattern([0, 1, 0, 0.5, 0.5, 0.9, 0.4, 0.8, 0.3])?.bars).toEqual([0, 1, 0, 0.5, 0.5, 0.9, 0.4, 0.8]);
    expect(pattern([0, 1, 0, 0.5])).not.toHaveProperty('bars');
    expect(pattern([0, 1, 0, 0.5, 0.5, Number.NaN, 0.4, 0.8])).not.toHaveProperty('bars');
    expect(pattern('bars')).not.toHaveProperty('bars');
    expect(pattern(Array.from({ length: (MAX_PATTERN_BARS + 50) * 4 }, () => 0.5))?.bars).toHaveLength(MAX_PATTERN_BARS * 4);
    expect(sanitizeDrawing({ id: 't', type: 'trendline', points: TWO, ...STYLE, bars: [0, 1, 0, 0.5, 0.5, 0.9, 0.4, 0.8] })).not.toHaveProperty('bars');
  });

  it('keeps the text of the tools that have text', () => {
    const table = sanitizeDrawing({ id: 't', type: 'table', points: ONE, ...STYLE, text: 'Level\tPrice\nEntry\t1' });
    expect(table?.text).toBe('Level\tPrice\nEntry\t1');
    expect(sanitizeDrawing({ id: 'p', type: 'pin', points: ONE, ...STYLE, text: '' })?.text).toBe('');
    // Any other drawing keeps it as its label.
    expect(sanitizeDrawing({ id: 'c', type: 'crossLine', points: ONE, ...STYLE, text: 'x' })).toMatchObject({ text: 'x' });
  });
});

describe('sanitizeDrawing: levels, hiding and intervals', () => {
  const level = { id: 'h', type: 'hray', points: ONE, ...STYLE };

  it('keeps the text, its colour and position and the price switch of a horizontal level or ray', () => {
    const clean = sanitizeDrawing({ ...level, text: 'Support', textColor: '#00ff00', textAlign: 'right', hidePrice: true });
    expect(clean).toMatchObject({ text: 'Support', textColor: '#00ff00', textAlign: 'right', hidePrice: true });
    expect(sanitizeDrawing({ ...level, type: 'hline', text: 'Target' })).toMatchObject({ text: 'Target' });
  });

  it('drops what is not valid, and the default position', () => {
    const clean = sanitizeDrawing({ ...level, text: '', textColor: 'not a colour', textAlign: 'left', hidePrice: false });
    expect(clean).not.toHaveProperty('text');
    expect(clean).not.toHaveProperty('textColor');
    expect(clean).not.toHaveProperty('textAlign');
    expect(clean).not.toHaveProperty('hidePrice');
    expect(sanitizeDrawing({ ...level, textAlign: 'diagonal' })).not.toHaveProperty('textAlign');
  });

  it('keeps the label of any other drawing, but the price switch of a level only', () => {
    const clean = sanitizeDrawing({ id: 't', type: 'trendline', points: TWO, ...STYLE, text: 'x', textColor: '#fff', textAlign: 'center', hidePrice: true });
    expect(clean).toMatchObject({ text: 'x', textColor: '#fff', textAlign: 'center' });
    expect(clean).not.toHaveProperty('hidePrice');
  });

  it('keeps no label colour or place on a text tool or a picture', () => {
    const note = sanitizeDrawing({ id: 'n', type: 'note', points: ONE, ...STYLE, text: 'Note', textColor: '#fff', textAlign: 'right' });
    expect(note).toMatchObject({ text: 'Note' });
    expect(note).not.toHaveProperty('textColor');
    expect(note).not.toHaveProperty('textAlign');
    const image = sanitizeDrawing({ id: 'i', type: 'image', points: ONE, ...STYLE, text: 'x', textColor: '#fff' });
    expect(image).not.toHaveProperty('text');
    expect(image).not.toHaveProperty('textColor');
  });

  it('cuts a long label', () => {
    expect(sanitizeDrawing({ ...level, text: 'x'.repeat(900) })?.text).toHaveLength(MAX_DRAWING_TEXT);
  });

  it('keeps hidden, on any drawing', () => {
    expect(sanitizeDrawing({ id: 't', type: 'trendline', points: TWO, ...STYLE, hidden: true })).toMatchObject({ hidden: true });
    expect(sanitizeDrawing({ id: 't', type: 'trendline', points: TWO, ...STYLE, hidden: 'yes' })).not.toHaveProperty('hidden');
  });

  it('keeps the intervals in interval order, once each, and drops the rest', () => {
    expect(sanitizeDrawing({ ...level, intervals: ['1D', '5m', '5m', 'nope', 7] })?.intervals).toEqual(['5m', '1D']);
  });

  it('treats no valid interval, or every interval, as all of them', () => {
    expect(sanitizeDrawing({ ...level, intervals: [] })).not.toHaveProperty('intervals');
    expect(sanitizeDrawing({ ...level, intervals: ['nope'] })).not.toHaveProperty('intervals');
    expect(sanitizeDrawing({ ...level, intervals: ['1m', '5m', '15m', '1h', '4h', '1D', '1W'] })).not.toHaveProperty('intervals');
    expect(sanitizeDrawing({ ...level, intervals: 'all' })).not.toHaveProperty('intervals');
  });
});

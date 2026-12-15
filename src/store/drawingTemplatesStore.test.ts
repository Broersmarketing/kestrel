import type { Drawing } from '../chart/drawings/types';
import {
  MAX_DRAWING_TEMPLATES,
  lookOf,
  lookPatch,
  resetDrawingTemplatesStore,
  sanitizeTemplates,
  templatesOf,
  useDrawingTemplatesStore,
} from './drawingTemplatesStore';

const store = () => useDrawingTemplatesStore.getState();
const LOOK = { color: '#e08a1e', lineWidth: 3, lineStyle: 'dashed' } as const;

beforeEach(() => {
  localStorage.clear();
  resetDrawingTemplatesStore();
});

describe('useDrawingTemplatesStore', () => {
  it('saves a look under a name, for one tool', () => {
    const result = store().saveTemplate('hray', '  Resistance ', LOOK);
    expect(result.ok).toBe(true);
    expect(store().templates).toEqual([{ id: expect.any(String), name: 'Resistance', type: 'hray', look: LOOK }]);
    expect(templatesOf(store().templates, 'hray')).toHaveLength(1);
    expect(templatesOf(store().templates, 'hline')).toHaveLength(0);
  });

  it('replaces a template of the same tool and name instead of adding another', () => {
    store().saveTemplate('hray', 'Resistance', LOOK);
    const id = store().templates[0].id;
    store().saveTemplate('hray', 'resistance', { ...LOOK, lineWidth: 1 });
    expect(store().templates).toHaveLength(1);
    expect(store().templates[0]).toMatchObject({ id, look: { lineWidth: 1 } });
    store().saveTemplate('hline', 'Resistance', LOOK);
    expect(store().templates).toHaveLength(2);
  });

  it('refuses a blank name and a full list', () => {
    expect(store().saveTemplate('hray', '   ', LOOK)).toMatchObject({ ok: false });
    for (let index = 0; index < MAX_DRAWING_TEMPLATES; index += 1) store().saveTemplate('hray', `t${index}`, LOOK);
    expect(store().saveTemplate('hray', 'one more', LOOK)).toMatchObject({ ok: false });
    expect(store().saveTemplate('hray', 't0', { ...LOOK, lineWidth: 4 }).ok).toBe(true);
    expect(store().templates).toHaveLength(MAX_DRAWING_TEMPLATES);
  });

  it('removes a template', () => {
    store().saveTemplate('hray', 'a', LOOK);
    store().removeTemplate(store().templates[0].id);
    expect(store().templates).toEqual([]);
  });

  it('is kept in storage and read back', () => {
    store().saveTemplate('hray', 'a', { ...LOOK, textColor: '#fff', textAlign: 'right', hidePrice: true });
    const stored = JSON.parse(localStorage.getItem('kestrel:drawing-templates') ?? '{}');
    expect(stored.state.templates).toHaveLength(1);
    expect(sanitizeTemplates(stored.state)[0].look).toEqual({ ...LOOK, textColor: '#fff', textAlign: 'right', hidePrice: true });
  });
});

describe('looks', () => {
  const drawing: Drawing = {
    id: 'd',
    type: 'hray',
    points: [{ time: 1, price: 2 }],
    ...LOOK,
    text: 'Support',
    textColor: '#00ff00',
    textAlign: 'center',
    hidden: true,
    intervals: ['5m'],
  };

  it('keeps only how a drawing looks', () => {
    expect(lookOf(drawing)).toEqual({ ...LOOK, textColor: '#00ff00', textAlign: 'center' });
  });

  it('clears what the look does not have, so a drawing does not end up a mix', () => {
    expect(lookPatch(LOOK)).toEqual({ ...LOOK, textColor: undefined, textAlign: undefined, hidePrice: undefined });
  });
});

describe('sanitizeTemplates', () => {
  it('drops invalid entries and repeated ids, and repairs the look', () => {
    const clean = sanitizeTemplates({
      templates: [
        { id: 'a', name: 'ok', type: 'hray', look: { color: 'nope', lineWidth: 99, lineStyle: 'wavy', textAlign: 'diagonal' } },
        { id: 'a', name: 'repeated id', type: 'hray', look: LOOK },
        { id: 'b', name: '', type: 'hray', look: LOOK },
        { id: 'c', name: 'unknown tool', type: 'nope', look: LOOK },
        'junk',
      ],
    });
    expect(clean).toHaveLength(1);
    expect(clean[0].look).toEqual({ color: expect.any(String), lineWidth: 4, lineStyle: 'solid' });
  });

  it('gives nothing for something that is not a list', () => {
    expect(sanitizeTemplates(null)).toEqual([]);
    expect(sanitizeTemplates({ templates: 'x' })).toEqual([]);
  });
});

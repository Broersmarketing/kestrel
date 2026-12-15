/**
 * Drawing templates: the look of a drawing (colour, line, label style) saved under a name, to give
 * to other drawings of the same tool later. A template keeps no position, no text and no
 * visibility, only how a drawing looks.
 *
 * Persisted under `kestrel:drawing-templates`.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Drawing, DrawingType, TextAlign } from '../chart/drawings/types';
import { DRAWING_TYPES, TEXT_ALIGNS } from '../chart/drawings/types';
import { uid } from '../lib/id';
import { DEFAULT_DRAWING_STYLE, LINE_STYLES, MAX_LINE_WIDTH, MIN_LINE_WIDTH, sanitizeColor } from './sanitize';
import type { MigrationSteps } from './migrate';
import { runMigrations } from './migrate';
import type { ActionResult } from './result';
import { fail, ok } from './result';
import { createSafeStorage, storageKey } from './storage';
import { clamp, isRecord, oneOf } from './validate';

/** Most templates kept, over all tools. */
export const MAX_DRAWING_TEMPLATES = 50;
/** Longest template name, in characters. */
export const MAX_TEMPLATE_NAME = 40;

/** What a template keeps of a drawing. */
export interface DrawingLook {
  color: string;
  lineWidth: number;
  lineStyle: Drawing['lineStyle'];
  textColor?: string;
  textAlign?: TextAlign;
  hidePrice?: boolean;
}

/** One saved look, for one drawing tool. */
export interface DrawingTemplate {
  id: string;
  name: string;
  type: DrawingType;
  look: DrawingLook;
}

interface TemplatesData {
  templates: DrawingTemplate[];
}

/** State and actions of `useDrawingTemplatesStore`. */
export interface DrawingTemplatesState extends TemplatesData {
  /**
   * Saves `look` as a template of `type` called `name`. A template of that tool with the same name
   * (any case) is replaced. Fails for a blank name or beyond MAX_DRAWING_TEMPLATES.
   */
  saveTemplate(type: DrawingType, name: string, look: DrawingLook): ActionResult<{ id: string }>;
  removeTemplate(id: string): void;
}

/** The look of `drawing`, as a template keeps it. */
export function lookOf(drawing: Drawing): DrawingLook {
  const look: DrawingLook = { color: drawing.color, lineWidth: drawing.lineWidth, lineStyle: drawing.lineStyle };
  if (drawing.textColor !== undefined) look.textColor = drawing.textColor;
  if (drawing.textAlign !== undefined) look.textAlign = drawing.textAlign;
  if (drawing.hidePrice === true) look.hidePrice = true;
  return look;
}

/**
 * The drawing patch that gives a drawing `look`. Properties the look does not have are cleared, so
 * the drawing looks like the template and not like a mix of the two.
 */
export function lookPatch(look: DrawingLook): Partial<Drawing> {
  return {
    color: look.color,
    lineWidth: look.lineWidth,
    lineStyle: look.lineStyle,
    textColor: look.textColor,
    textAlign: look.textAlign,
    hidePrice: look.hidePrice,
  };
}

const STORAGE_NAME = storageKey('drawing-templates');
const VERSION = 1;
const MIGRATIONS: MigrationSteps = {};

function sanitizeLook(raw: unknown): DrawingLook {
  const source = isRecord(raw) ? raw : {};
  const look: DrawingLook = {
    color: sanitizeColor(source.color, DEFAULT_DRAWING_STYLE.color),
    lineWidth:
      typeof source.lineWidth === 'number' && Number.isFinite(source.lineWidth)
        ? clamp(Math.round(source.lineWidth), MIN_LINE_WIDTH, MAX_LINE_WIDTH)
        : DEFAULT_DRAWING_STYLE.lineWidth,
    lineStyle: oneOf(source.lineStyle, LINE_STYLES, DEFAULT_DRAWING_STYLE.lineStyle),
  };
  if (typeof source.textColor === 'string') {
    const textColor = sanitizeColor(source.textColor, '');
    if (textColor !== '') look.textColor = textColor;
  }
  if (source.textAlign === 'center' || source.textAlign === 'right') look.textAlign = oneOf(source.textAlign, TEXT_ALIGNS, 'left');
  if (source.hidePrice === true) look.hidePrice = true;
  return look;
}

/** Repairs persisted templates: invalid entries and repeated ids are dropped. */
export function sanitizeTemplates(raw: unknown): DrawingTemplate[] {
  const list = isRecord(raw) && Array.isArray(raw.templates) ? raw.templates : [];
  const out: DrawingTemplate[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id === '' || seen.has(entry.id)) continue;
    const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, MAX_TEMPLATE_NAME) : '';
    if (name === '' || typeof entry.type !== 'string' || !(DRAWING_TYPES as readonly string[]).includes(entry.type)) continue;
    seen.add(entry.id);
    out.push({ id: entry.id, name, type: entry.type as DrawingType, look: sanitizeLook(entry.look) });
    if (out.length >= MAX_DRAWING_TEMPLATES) break;
  }
  return out;
}

/** Drawing templates store. See `DrawingTemplatesState`. */
export const useDrawingTemplatesStore = create<DrawingTemplatesState>()(
  persist(
    (set, get) => ({
      templates: [],

      saveTemplate(type, name, look) {
        const trimmed = name.trim().slice(0, MAX_TEMPLATE_NAME);
        if (trimmed === '') return fail('Give the template a name.');
        const same = get().templates.find((template) => template.type === type && template.name.toLowerCase() === trimmed.toLowerCase());
        if (!same && get().templates.length >= MAX_DRAWING_TEMPLATES) {
          return fail(`You can keep up to ${MAX_DRAWING_TEMPLATES} templates. Remove some to add more.`);
        }
        const template: DrawingTemplate = { id: same?.id ?? uid('tpl'), name: trimmed, type, look: sanitizeLook(look) };
        set({ templates: same ? get().templates.map((entry) => (entry === same ? template : entry)) : [...get().templates, template] });
        return ok({ id: template.id });
      },
      removeTemplate(id) {
        const next = get().templates.filter((template) => template.id !== id);
        if (next.length !== get().templates.length) set({ templates: next });
      },
    }),
    {
      name: STORAGE_NAME,
      version: VERSION,
      storage: createSafeStorage<TemplatesData>(),
      partialize: (state): TemplatesData => ({ templates: state.templates }),
      migrate: (persisted, version) => runMigrations(persisted, version, VERSION, MIGRATIONS) as TemplatesData,
      merge: (persisted, current) => ({ ...current, templates: sanitizeTemplates(persisted) }),
    },
  ),
);

/** The templates of one tool, in the order they were saved. */
export function templatesOf(templates: readonly DrawingTemplate[], type: DrawingType): DrawingTemplate[] {
  return templates.filter((template) => template.type === type);
}

/** Back to no templates. */
export function resetDrawingTemplatesStore(): void {
  useDrawingTemplatesStore.setState({ templates: [] });
}

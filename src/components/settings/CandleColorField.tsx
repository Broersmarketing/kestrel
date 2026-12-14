import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Button, ColorSwatchPicker, Popover, TextField, Tooltip, useId } from '../../ui';

/** Quick picks for candle colours: greens, reds, other hues, then neutrals from white to black. */
export const CANDLE_SWATCHES: readonly string[] = [
  '#4cc38a',
  '#26a69a',
  '#00c176',
  '#2e7d32',
  '#f0616d',
  '#ef5350',
  '#ff3b5c',
  '#b71c1c',
  '#5b9cf6',
  '#2962ff',
  '#f57c00',
  '#ffd166',
  '#c77dff',
  '#ffffff',
  '#b8bcc4',
  '#5f6670',
  '#1c1f23',
  '#000000',
];

const HEX6 = /^#?([0-9a-f]{6})$/i;
const HEX3 = /^#?([0-9a-f]{3})$/i;

const RGB = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/i;

/**
 * `color` as #rrggbb for the hex field and the native picker, or null when it cannot be one: hex
 * colours, and opaque rgb() / rgba() (the form the theme's colours are read back in).
 */
export function toHex6(color: string): string | null {
  const text = color.trim();
  const rgb = RGB.exec(text);
  if (rgb) {
    const alpha = rgb[4];
    if (alpha !== undefined && (alpha.endsWith('%') ? Number.parseFloat(alpha) < 100 : Number.parseFloat(alpha) < 1)) return null;
    const channels = [rgb[1], rgb[2], rgb[3]].map((part) => Number.parseInt(part, 10));
    if (channels.some((value) => value > 255)) return null;
    return `#${channels.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
  }
  const six = HEX6.exec(text);
  if (six) return `#${six[1].toLowerCase()}`;
  const three = HEX3.exec(text);
  if (three) return `#${three[1].replace(/./g, (digit) => digit + digit).toLowerCase()}`;
  return null;
}

function isTransparent(color: string): boolean {
  return color.trim().toLowerCase() === 'transparent';
}

/** Props for {@link CandleColorField}. */
export interface CandleColorFieldProps {
  /** What the colour is for, e.g. "Rising body". Names the button and the popover. */
  label: string;
  value: string;
  onChange: (color: string) => void;
  /** Offer "No fill" (bodies only: a transparent body leaves just the border). */
  allowNoFill?: boolean;
}

/**
 * One candle colour: a swatch button that opens quick picks, the browser's colour picker (any
 * colour), a hex field and, for bodies, "No fill". Every change applies immediately.
 */
export function CandleColorField({ label, value, onChange, allowNoFill = false }: CandleColorFieldProps) {
  const hexId = useId();
  const hex = toHex6(value);
  const [draft, setDraft] = useState(hex ?? '');
  useEffect(() => setDraft(hex ?? ''), [hex]);

  const shown = isTransparent(value) ? 'no fill' : (hex ?? value);
  const commitDraft = (text: string): void => {
    setDraft(text);
    const next = toHex6(text);
    if (next && (text.trim().length === 7 || text.trim().length === 6)) onChange(next);
  };

  return (
    <Popover
      aria-label={`${label} colour`}
      placement="bottom"
      trigger={
        <Tooltip content={`${label}: ${shown}`} describeChild={false}>
          <button type="button" className="k-candle-color" aria-label={`${label} colour: ${shown}`}>
            <span
              className="k-candle-color__swatch"
              data-transparent={isTransparent(value) ? '' : undefined}
              style={{ '--k-swatch': value } as CSSProperties}
              aria-hidden="true"
            />
          </button>
        </Tooltip>
      }
    >
      <div className="k-candle-color__panel">
        <ColorSwatchPicker size="sm" colors={CANDLE_SWATCHES} value={hex ?? value} onChange={onChange} aria-label={`${label} colour`} />
        <div className="k-candle-color__custom">
          <label className="k-candle-color__native">
            <input type="color" value={hex ?? '#000000'} onChange={(event) => onChange(event.target.value)} aria-label={`${label}: pick any colour`} />
            <span>Any colour</span>
          </label>
          <TextField
            id={hexId}
            size="sm"
            label="Hex"
            hideLabel
            value={draft}
            onValueChange={commitDraft}
            placeholder="#26a69a"
            maxLength={7}
            spellCheck={false}
            autoComplete="off"
            className="k-candle-color__hex"
            aria-label={`${label}: hex value`}
          />
        </div>
        {allowNoFill ? (
          <Button size="sm" variant="ghost" aria-pressed={isTransparent(value)} onClick={() => onChange('transparent')}>
            No fill
          </Button>
        ) : null}
      </div>
    </Popover>
  );
}

/**
 * Decoding of Yahoo Finance's price stream (`wss://streamer.finance.yahoo.com`). Pure: no network,
 * and no imports, so the stream module can use it without depending on the request layer.
 */

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Trading-hours state of a streamed price (Yahoo's `marketHours`): only 'regular' prices are used,
 * because the app charts regular hours only.
 */
export type MarketHours = 'pre' | 'regular' | 'post' | 'extended' | 'unknown';

const MARKET_HOURS: readonly MarketHours[] = ['pre', 'regular', 'post', 'extended'];

/**
 * The gap between neighbouring single-precision floats around `value`. Yahoo's stream sends prices
 * as single-precision floats, which hold about seven significant digits, so a streamed price is
 * within half of this of the real one: 0.0625 for a price near 700,000, about 0.00002 near 200. 0 for 0 and anything that is not a finite number.
 */
export function float32Step(value: number): number {
  const size = Math.abs(value);
  if (!Number.isFinite(size) || size === 0) return 0;
  // Below 2^-126 the floats are subnormal and evenly spaced.
  return 2 ** (Math.max(Math.floor(Math.log2(size)), -126) - 23);
}

/** One price pushed by Yahoo Finance's stream. */
export interface PricingMessage {
  /** Yahoo's ticker, e.g. 'AAPL'. */
  ticker: string;
  /** A single-precision float widened: only as exact as {@link float32Step} allows. */
  price: number;
  /** Time of the trade, unix ms. */
  time: number;
  marketHours: MarketHours;
  /** The session's cumulative volume, when the message carries it. */
  dayVolume: number | null;
}

/**
 * Decodes one message of Yahoo Finance's stream (`wss://streamer.finance.yahoo.com`): a JSON
 * envelope `{ "type": "pricing", "message": "<base64>" }` around a protocol-buffer `PricingData`
 * record. Only the fields the app uses are read: 1 id, 2 price (float), 3 time (sint64 ms),
 * 7 marketHours, 9 dayVolume (sint64). Returns null for anything else or anything malformed.
 */
export function decodePricingMessage(data: unknown): PricingMessage | null {
  let envelope: unknown;
  try {
    envelope = typeof data === 'string' ? JSON.parse(data) : null;
  } catch {
    return null;
  }
  if (!isObject(envelope) || envelope.type !== 'pricing' || typeof envelope.message !== 'string') return null;
  let bytes: Uint8Array;
  try {
    const binary = atob(envelope.message);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  } catch {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  // Varints up to 64 bits; JavaScript numbers hold every value these fields take exactly.
  const varint = (): number => {
    let result = 0;
    let scale = 1;
    for (let shift = 0; shift < 70; shift += 7) {
      if (at >= bytes.length) throw new RangeError('truncated');
      const byte = bytes[at];
      at += 1;
      result += (byte & 0x7f) * scale;
      if ((byte & 0x80) === 0) return result;
      scale *= 128;
    }
    throw new RangeError('varint too long');
  };
  const zigzag = (value: number): number => (value % 2 === 0 ? value / 2 : -(value + 1) / 2);

  let ticker = '';
  let price = NaN;
  let time = NaN;
  let hours: MarketHours = 'unknown';
  let dayVolume: number | null = null;
  try {
    while (at < bytes.length) {
      const key = varint();
      const field = Math.floor(key / 8);
      const wire = key % 8;
      if (wire === 0) {
        const value = varint();
        if (field === 3) time = zigzag(value);
        else if (field === 7) hours = MARKET_HOURS[value] ?? 'unknown';
        else if (field === 9) dayVolume = zigzag(value);
      } else if (wire === 5) {
        if (at + 4 > bytes.length) return null;
        if (field === 2) price = view.getFloat32(at, true);
        at += 4;
      } else if (wire === 1) {
        if (at + 8 > bytes.length) return null;
        at += 8;
      } else if (wire === 2) {
        const length = varint();
        if (at + length > bytes.length) return null;
        if (field === 1) ticker = new TextDecoder().decode(bytes.subarray(at, at + length));
        at += length;
      } else {
        return null;
      }
    }
  } catch {
    return null;
  }
  if (ticker === '' || !Number.isFinite(price) || price <= 0 || !Number.isFinite(time) || time <= 0) return null;
  return { ticker, price, time, marketHours: hours, dayVolume: dayVolume !== null && dayVolume >= 0 ? dayVolume : null };
}

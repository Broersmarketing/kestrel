/**
 * Finds the part of a ticker or name that a search query matched, using the same normalisation as
 * the symbol search (case, spaces, '/' and '-' are ignored), so the picker can emphasise it.
 */

const SEPARATOR = /[\s/-]/;

/** A half-open character range `[start, end)` in the original text. */
export type MatchRange = readonly [start: number, end: number];

/**
 * The range of `text` matched by `query`, or null when there is no match (or the query is empty).
 * A match at the start of a word wins over an earlier match inside a word, mirroring how results
 * are ranked. The range may span separators: 'eurusd' matches all of 'Euro / US' in
 * 'Euro / US Dollar' only if those letters are contiguous once separators are dropped.
 */
export function matchRange(text: string, query: string): MatchRange | null {
  const wanted = query.toLowerCase().replace(/[\s/-]+/g, '');
  if (wanted === '') return null;

  let normalised = '';
  const origin: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (SEPARATOR.test(char)) continue;
    normalised += char.toLowerCase();
    origin.push(index);
  }

  let fallback = -1;
  let at = normalised.indexOf(wanted);
  while (at !== -1) {
    const start = origin[at];
    if (start === 0 || SEPARATOR.test(text[start - 1])) {
      fallback = at;
      break;
    }
    if (fallback === -1) fallback = at;
    at = normalised.indexOf(wanted, at + 1);
  }
  if (fallback === -1) return null;
  return [origin[fallback], origin[fallback + wanted.length - 1] + 1];
}

/** `text` split around its match: `[before, match, after]`; `match` is '' when nothing matched. */
export function splitMatch(text: string, query: string): readonly [string, string, string] {
  const range = matchRange(text, query);
  if (!range) return [text, '', ''];
  return [text.slice(0, range[0]), text.slice(range[0], range[1]), text.slice(range[1])];
}

#!/usr/bin/env node
/**
 * Regenerates the list of US-listed stocks and ETFs the app knows: every common stock, ADR and
 * ETF listed on Nasdaq, NYSE, NYSE American, NYSE Arca, Cboe BZX and IEX, with its sector and the
 * number of decimals its price needs.
 *
 *   npm run update:stocks
 *
 * Sources (public, no key):
 *  - https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt  securities listed on Nasdaq
 *  - https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt   securities listed on the other US exchanges
 *    Both are Nasdaq Trader's daily symbol directories: ticker, name, exchange, ETF flag, test issues.
 *  - https://api.nasdaq.com/api/screener/stocks and /screener/etf  sector, market value and last
 *    price, from the screener on nasdaq.com. This is the endpoint Nasdaq's own site uses and is not
 *    a documented API; when it cannot be read, stocks have no sector, keep the directories' order
 *    and are priced with two decimals. The app itself never calls it.
 *
 * Left out: test issues, warrants, rights, units, preferred shares and notes (they are not
 * stocks), and tickers that do not fit the app's ticker format.
 *
 * Stocks are ordered by market value, largest first, so browsing and ties in search show the
 * biggest companies first; ETFs follow in alphabetical order. The last price only decides the
 * decimals (four for prices under one dollar); nothing in the file is a quote.
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/usListings.generated.ts');
const DIRECTORY = 'https://www.nasdaqtrader.com/dynamic/SymDir';
const SCREENER = 'https://api.nasdaq.com/api/screener';
/** Exchange codes of otherlisted.txt; Nasdaq listings get 'Q'. */
const EXCHANGES = new Set(['Q', 'N', 'A', 'P', 'Z', 'V']);
/** A plain ticker, or a share class such as BRK.B. */
const TICKER = /^[A-Z]{1,5}(\.[A-Z])?$/;
/** Not stocks: warrants, rights, units, preferred shares, notes, and depositary shares of preferreds. */
const NOT_A_STOCK =
  /\b(warrants?|rights?|units?|preferred|preference|notes? due|debentures?|subordinated|senior notes?|% notes|trust preferred|contingent value)\b|depositary shares?,? each representing a 1\//i;
const ETF_NOT_A_FUND = /\b(warrants?|rights?)\b/i;

async function text(url, headers = {}) {
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0', ...headers } });
  if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}`);
  return response.text();
}

async function json(url) {
  return JSON.parse(await text(url, { accept: 'application/json' }));
}

/** Rows of a pipe-separated directory file, as objects keyed by its header. The trailer line is dropped. */
function parseDirectory(body) {
  const lines = body.split(/\r?\n/).filter((line) => line.trim() !== '' && !line.startsWith('File Creation Time'));
  const header = lines.shift().split('|');
  return lines.map((line) => Object.fromEntries(line.split('|').map((value, i) => [header[i], value.trim()])));
}

/** Plain company names: no "Common Stock", "Ordinary Shares" or ADR boilerplate. */
function cleanName(raw) {
  let name = raw.replace(/\s+/g, ' ').trim();
  name = name.replace(/,? (each|every) (representing|represents).*$/i, '');
  name = name.replace(/\s*-?\s*(Sponsored )?American Deposit[ao]ry (Shares?|Receipts?).*$/i, ' ADR');
  name = name.replace(/\s*When[- ]Issued$/i, '');
  for (let pass = 0; pass < 3; pass += 1) {
    name = name
      .replace(/\s*-\s*$/, '')
      .replace(/\s+-?\s*(Class [A-Z])\s+(Common Stock|Capital Stock|Common Shares?|Ordinary Shares?|Subordinate Voting Shares?|Shares?)\b.*$/i, ' $1')
      .replace(/\s+-?\s*(Common Stock|Capital Stock|Common Shares?|Ordinary Shares?|Shares of Beneficial Interest|Common Units?( Representing.*)?|Units? Representing.*|Limited Partnership Units?|(New York )?Registry Shares?|Registered Shares?|Voting Shares?)\s*(\(.*\))?\s*$/i, '')
      .replace(/\s+New$/, '')
      .replace(/\s+-$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return name.replace(/[,;]$/, '').trim() || raw.trim();
}

/** Decimals for a quoted price such as "$0.4512": four below one dollar, otherwise two. */
function precisionOf(price) {
  const value = Number.parseFloat(String(price ?? '').replace(/[$,]/g, ''));
  return Number.isFinite(value) && value > 0 && value < 1 ? 4 : 2;
}

/** The screener writes share classes with a slash ("BRK/B"); the directories with a dot. */
const screenerTicker = (symbol) => String(symbol ?? '').trim().replace('/', '.');

async function screener() {
  try {
    const [stocks, etfs] = await Promise.all([json(`${SCREENER}/stocks?tableonly=true&download=true`), json(`${SCREENER}/etf?tableonly=true&download=true`)]);
    const bySymbol = new Map();
    for (const row of stocks.data?.rows ?? []) {
      const cap = Number.parseFloat(row.marketCap);
      bySymbol.set(screenerTicker(row.symbol), { sector: String(row.sector ?? '').trim(), cap: Number.isFinite(cap) ? cap : 0, precision: precisionOf(row.lastsale) });
    }
    for (const row of etfs.data?.data?.rows ?? []) {
      bySymbol.set(screenerTicker(row.symbol), { sector: '', cap: 0, precision: precisionOf(row.lastSalePrice) });
    }
    return bySymbol;
  } catch (error) {
    console.warn(`Screener unavailable (${error.message}); stocks get no sector and two decimals.`);
    return new Map();
  }
}

async function main() {
  const [nasdaq, other, details] = await Promise.all([text(`${DIRECTORY}/nasdaqlisted.txt`), text(`${DIRECTORY}/otherlisted.txt`), screener()]);
  const listings = [
    ...parseDirectory(nasdaq).map((row) => ({ symbol: row.Symbol, name: row['Security Name'], exchange: 'Q', etf: row.ETF === 'Y', test: row['Test Issue'] === 'Y' })),
    ...parseDirectory(other).map((row) => ({ symbol: row['ACT Symbol'], name: row['Security Name'], exchange: row.Exchange, etf: row.ETF === 'Y', test: row['Test Issue'] === 'Y' })),
  ];

  const seen = new Set();
  const stocks = [];
  const etfs = [];
  let skipped = 0;
  for (const listing of listings) {
    const symbol = listing.symbol;
    const usable =
      !listing.test &&
      EXCHANGES.has(listing.exchange) &&
      TICKER.test(symbol) &&
      !/\.(W|WS|U|R|RT)$/.test(symbol) &&
      !(listing.etf ? ETF_NOT_A_FUND : NOT_A_STOCK).test(listing.name) &&
      !seen.has(symbol);
    if (!usable) {
      skipped += 1;
      continue;
    }
    seen.add(symbol);
    const detail = details.get(symbol);
    const row = { symbol, name: cleanName(listing.name), exchange: listing.exchange, sector: detail?.sector ?? '', cap: detail?.cap ?? 0, precision: detail?.precision ?? 2 };
    (listing.etf ? etfs : stocks).push(row);
  }
  stocks.sort((a, b) => b.cap - a.cap || a.symbol.localeCompare(b.symbol));
  etfs.sort((a, b) => a.symbol.localeCompare(b.symbol));

  const sectors = [...new Set(stocks.map((row) => row.sector).filter(Boolean))].sort();
  const sectorIndex = new Map(sectors.map((sector, i) => [sector, i]));
  const encode = (row, kind) => {
    const sector = row.sector ? sectorIndex.get(row.sector) : -1;
    return `  ${JSON.stringify([row.symbol, row.name, row.exchange, kind, sector, row.precision])},`;
  };
  const date = new Date().toISOString().slice(0, 10);
  writeFileSync(
    OUT,
    `/**
 * Every US-listed stock and ETF on ${date}: Nasdaq, NYSE, NYSE American, NYSE Arca, Cboe BZX and IEX.
 * Each row: ticker, name, exchange code (Q Nasdaq, N NYSE, A NYSE American, P NYSE Arca, Z Cboe BZX,
 * V IEX), kind (s stock, e ETF), index into US_SECTORS (-1: none), price decimals.
 * Stocks come first, largest market value first; then ETFs alphabetically.
 *
 * GENERATED by scripts/update-us-listings.mjs (npm run update:stocks). Do not edit by hand.
 */
export const US_SECTORS: readonly string[] = ${JSON.stringify(sectors)};

export const US_LISTINGS: readonly (readonly [symbol: string, name: string, exchange: string, kind: 's' | 'e', sector: number, pricePrecision: number])[] = [
${stocks.map((row) => encode(row, 's')).join('\n')}
${etfs.map((row) => encode(row, 'e')).join('\n')}
];
`,
  );
  console.log(`Wrote ${stocks.length} stocks and ${etfs.length} ETFs (${skipped} other listings left out) to ${OUT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

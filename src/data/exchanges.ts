/**
 * The stock exchanges outside the US whose shares and funds can be added through the worldwide
 * search, keyed by the exchange code Yahoo Finance uses. Descriptive facts only.
 *
 * Yahoo Finance serves these exchanges with a delay (usually 15 minutes or more, set by each
 * exchange), so their prices are always described as delayed.
 */
import type { ExchangeSessionId } from '../types';

/** One exchange outside the US. */
export interface WorldExchange {
  /** Yahoo Finance's code, e.g. 'AMS'. */
  readonly code: string;
  /** Short venue label shown with a symbol, e.g. 'AMSTERDAM'. */
  readonly label: string;
  /** Full name for search results and details, e.g. 'Euronext Amsterdam'. */
  readonly name: string;
  /** Country, for search results. */
  readonly country: string;
  readonly session: ExchangeSessionId;
  /**
   * The currency most of its listings trade in. A listing's own currency comes from Yahoo Finance
   * when it is added (an ETF in London can trade in US dollars).
   */
  readonly currency: string;
}

function exchange(code: string, label: string, name: string, country: string, currency: string): WorldExchange {
  return Object.freeze({ code, label, name, country, session: code.toLowerCase() as ExchangeSessionId, currency });
}

const LIST: readonly WorldExchange[] = [
  exchange('AMS', 'AMSTERDAM', 'Euronext Amsterdam', 'Netherlands', 'EUR'),
  exchange('PAR', 'PARIS', 'Euronext Paris', 'France', 'EUR'),
  exchange('BRU', 'BRUSSELS', 'Euronext Brussels', 'Belgium', 'EUR'),
  exchange('LIS', 'LISBON', 'Euronext Lisbon', 'Portugal', 'EUR'),
  exchange('ISE', 'DUBLIN', 'Euronext Dublin', 'Ireland', 'EUR'),
  exchange('MIL', 'MILAN', 'Euronext Milan', 'Italy', 'EUR'),
  exchange('MCE', 'MADRID', 'Bolsa de Madrid', 'Spain', 'EUR'),
  exchange('GER', 'XETRA', 'Xetra', 'Germany', 'EUR'),
  exchange('LSE', 'LSE', 'London Stock Exchange', 'United Kingdom', 'GBp'),
  exchange('EBS', 'SIX', 'SIX Swiss Exchange', 'Switzerland', 'CHF'),
  exchange('VIE', 'VIENNA', 'Wiener Börse', 'Austria', 'EUR'),
  exchange('STO', 'STOCKHOLM', 'Nasdaq Stockholm', 'Sweden', 'SEK'),
  exchange('HEL', 'HELSINKI', 'Nasdaq Helsinki', 'Finland', 'EUR'),
  exchange('CPH', 'COPENHAGEN', 'Nasdaq Copenhagen', 'Denmark', 'DKK'),
  exchange('OSL', 'OSLO', 'Oslo Børs', 'Norway', 'NOK'),
  exchange('WSE', 'WARSAW', 'Warsaw Stock Exchange', 'Poland', 'PLN'),
  exchange('TOR', 'TSX', 'Toronto Stock Exchange', 'Canada', 'CAD'),
  exchange('SAO', 'B3', 'B3 (São Paulo)', 'Brazil', 'BRL'),
  exchange('MEX', 'BMV', 'Bolsa Mexicana de Valores', 'Mexico', 'MXN'),
  exchange('JPX', 'TOKYO', 'Tokyo Stock Exchange', 'Japan', 'JPY'),
  exchange('HKG', 'HKEX', 'Hong Kong Stock Exchange', 'Hong Kong', 'HKD'),
  exchange('SHH', 'SHANGHAI', 'Shanghai Stock Exchange', 'China', 'CNY'),
  exchange('SHZ', 'SHENZHEN', 'Shenzhen Stock Exchange', 'China', 'CNY'),
  exchange('KSC', 'KRX', 'Korea Exchange', 'South Korea', 'KRW'),
  exchange('TAI', 'TWSE', 'Taiwan Stock Exchange', 'Taiwan', 'TWD'),
  exchange('NSI', 'NSE', 'National Stock Exchange of India', 'India', 'INR'),
  exchange('BSE', 'BSE', 'BSE (Bombay Stock Exchange)', 'India', 'INR'),
  exchange('SES', 'SGX', 'Singapore Exchange', 'Singapore', 'SGD'),
  exchange('ASX', 'ASX', 'Australian Securities Exchange', 'Australia', 'AUD'),
  exchange('NZE', 'NZX', 'NZX (New Zealand)', 'New Zealand', 'NZD'),
  exchange('JNB', 'JSE', 'Johannesburg Stock Exchange', 'South Africa', 'ZAc'),
  exchange('TLV', 'TASE', 'Tel Aviv Stock Exchange', 'Israel', 'ILA'),
  exchange('SAU', 'TADAWUL', 'Saudi Exchange (Tadawul)', 'Saudi Arabia', 'SAR'),
];

const BY_CODE: ReadonlyMap<string, WorldExchange> = new Map(LIST.map((entry) => [entry.code, entry]));

/** The exchange with Yahoo Finance code `code`, or undefined when it is not one the app lists. */
export function worldExchange(code: unknown): WorldExchange | undefined {
  return typeof code === 'string' ? BY_CODE.get(code) : undefined;
}

/** Every listed exchange outside the US, in display order. */
export function listWorldExchanges(): readonly WorldExchange[] {
  return LIST;
}

import { listDataSources } from '../../data';
import type { DataSourceInfo } from '../../types';

/** Badge text and tooltip for a place that shows prices from one or several data sources. */
export interface SourceSummary {
  /** One source: its label ('Yahoo Finance · delayed'). Several: 'Yahoo Finance (delayed), Binance (real-time)'. */
  label: string;
  /** The sources' explanations, one after the other. */
  description: string;
}

/**
 * Describes the data sources behind a group of prices (a watchlist, a search result). An empty
 * list stands for "any of them" and is described as all sources.
 */
export function summariseSources(sources: readonly DataSourceInfo[]): SourceSummary {
  const used = sources.length > 0 ? sources : listDataSources();
  if (used.length === 1) return { label: used[0].label, description: used[0].description };
  return {
    label: used.map((source) => `${source.name} (${source.note})`).join(', '),
    description: used.map((source) => source.description).join(' '),
  };
}

/** "Yahoo Finance and Binance": the names of several sources as a phrase. */
export function sourceNames(sources: readonly DataSourceInfo[]): string {
  const names = sources.map((source) => source.name);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

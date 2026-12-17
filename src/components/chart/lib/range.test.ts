import { NOW_OPEN, NOW_WEEKEND } from '../../../data/testing';
import { INTERVAL_MS } from '../../../types';
import { barsLabel, chartAriaLabel } from './labels';
import { DEFAULT_BAR_COUNT, MAX_BAR_COUNT, barsForSpan, barsPerWeek, initialBarCount, missingBarCount, presetWindow } from './range';

const DAY = 86_400_000;

describe('barsPerWeek', () => {
  it('counts every hour of the week: the markets never close', () => {
    expect(barsPerWeek('1D')).toBe(7);
    expect(barsPerWeek('1W')).toBe(1);
    expect(barsPerWeek('4h')).toBe(42);
    expect(barsPerWeek('1h')).toBe(24 * 7);
    expect(barsPerWeek('5m')).toBe(12 * 24 * 7);
  });
});

describe('barsForSpan', () => {
  it('scales with the span and is never negative', () => {
    expect(barsForSpan('1D', 7 * DAY)).toBe(7);
    expect(barsForSpan('1D', 365 * DAY)).toBe(365);
    expect(barsForSpan('1h', DAY)).toBe(24);
    expect(barsForSpan('1h', 0)).toBe(0);
    expect(barsForSpan('1h', -DAY)).toBe(0);
    expect(barsForSpan('1h', Number.NaN)).toBe(0);
  });
});

describe('initialBarCount', () => {
  it('is the default without a preset or when the preset is for another interval', () => {
    expect(initialBarCount('1D', null, NOW_OPEN)).toBe(DEFAULT_BAR_COUNT);
    expect(initialBarCount('1D', '1M', NOW_OPEN)).toBe(DEFAULT_BAR_COUNT);
  });

  it('covers the preset window with a margin, within the cap', () => {
    expect(initialBarCount('5m', '1D', NOW_OPEN)).toBe(DEFAULT_BAR_COUNT);
    const month = initialBarCount('1h', '1M', NOW_OPEN);
    expect(month).toBeGreaterThan(30 * 24);
    expect(month).toBeLessThan(30 * 24 * 1.3);
    expect(initialBarCount('1W', 'ALL', NOW_OPEN)).toBe(MAX_BAR_COUNT);
    expect(initialBarCount('1W', '5Y', NOW_OPEN)).toBe(DEFAULT_BAR_COUNT);
  });
});

describe('missingBarCount', () => {
  it('asks for the gap with a margin, and for the cap when everything is wanted', () => {
    expect(missingBarCount('1D', NOW_OPEN, NOW_OPEN - 7 * DAY)).toBe(DEFAULT_BAR_COUNT);
    expect(missingBarCount('1h', NOW_OPEN, NOW_OPEN - 60 * DAY)).toBeGreaterThan(60 * 24);
    expect(missingBarCount('1m', NOW_OPEN, NOW_OPEN - 365 * DAY)).toBe(MAX_BAR_COUNT);
    expect(missingBarCount('1D', NOW_OPEN, null)).toBe(MAX_BAR_COUNT);
  });
});

describe('presetWindow', () => {
  it('ends at the wall clock while the newest bar is still forming', () => {
    const lastBar = NOW_OPEN - (NOW_OPEN % INTERVAL_MS['5m']);
    const window = presetWindow('1D', '5m', lastBar, NOW_OPEN);
    expect(window).toEqual({ from: NOW_OPEN - DAY, to: NOW_OPEN });
  });

  it('counts back from the end of the data when the newest bar is old', () => {
    // The newest loaded bar is Friday's 20:55 UTC one.
    const lastBar = Date.UTC(2026, 11, 11, 20, 55);
    const window = presetWindow('1D', '5m', lastBar, NOW_WEEKEND);
    expect(window.to).toBe(Date.UTC(2026, 11, 11, 21, 0));
    expect(window.from).toBe(Date.UTC(2026, 11, 10, 21, 0));
  });

  it('starts year-to-date on 1 January UTC and leaves "All" without a start', () => {
    const ytd = presetWindow('YTD', '1D', Date.UTC(2026, 11, 10), NOW_OPEN);
    expect(ytd.from).toBe(Date.UTC(2026, 0, 1));
    expect(ytd.to).toBe(NOW_OPEN);
    expect(presetWindow('ALL', '1W', Date.UTC(2026, 11, 7), NOW_OPEN).from).toBeNull();
  });
});

describe('labels', () => {
  it('names bars in the singular and the chart with its data source', () => {
    expect(barsLabel('1D')).toBe('1 day bars');
    expect(barsLabel('5m')).toBe('5 minute bars');
    expect(barsLabel('4h')).toBe('4 hour bars');
    expect(chartAriaLabel('BTCUSDT', '1h')).toBe('BTCUSDT price chart, 1 hour bars, data refreshed every 3 seconds');
  });
});

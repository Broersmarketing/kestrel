import type { PriceAlert } from './alertsStore';
import { MAX_ALERTS, alertFires, resetAlertsStore, sanitizeAlerts, selectActiveAlertCount, useAlertsStore } from './alertsStore';
import { onAlertTriggered, startAlertMonitoring } from './alerts';
import { QUOTE_TICK_MS, resetQuoteService } from './quotes';
import { fakeMarket } from './testing/fakeData';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);

const alerts = () => useAlertsStore.getState();
const tick = (times = 1) => vi.advanceTimersByTime(QUOTE_TICK_MS * times);

describe('alertFires', () => {
  it('fires a crossing in either direction, and only when the level is reached', () => {
    expect(alertFires('crossing', 100, 99, 100)).toBe(true);
    expect(alertFires('crossing', 100, 101, 99.5)).toBe(true);
    expect(alertFires('crossing', 100, 98, 99)).toBe(false);
    expect(alertFires('crossing', 100, 100, 101)).toBe(false);
  });

  it('fires a directional crossing only in its direction', () => {
    expect(alertFires('crossing-up', 100, 99, 101)).toBe(true);
    expect(alertFires('crossing-up', 100, 101, 99)).toBe(false);
    expect(alertFires('crossing-down', 100, 101, 99)).toBe(true);
    expect(alertFires('crossing-down', 100, 99, 101)).toBe(false);
  });

  it('needs a previous price for a crossing but not for a level', () => {
    expect(alertFires('crossing', 100, null, 120)).toBe(false);
    expect(alertFires('above', 100, null, 100.01)).toBe(true);
    expect(alertFires('above', 100, null, 100)).toBe(false);
    expect(alertFires('below', 100, null, 99.99)).toBe(true);
    expect(alertFires('below', 100, 50, Number.NaN)).toBe(false);
  });
});

describe('useAlertsStore', () => {
  beforeEach(() => {
    localStorage.clear();
    resetAlertsStore();
  });

  it('adds alerts newest first and refuses unknown symbols and bad prices', () => {
    expect(alerts().addAlert({ symbol: 'btcusdt', condition: 'crossing', price: 200 }).ok).toBe(true);
    expect(alerts().addAlert({ symbol: 'ETHUSDT', condition: 'above', price: 400, message: '  breakout  ' }).ok).toBe(true);
    expect(alerts().alerts.map((alert) => [alert.symbol, alert.message])).toEqual([
      ['ETHUSDT', 'breakout'],
      ['BTCUSDT', ''],
    ]);
    expect(alerts().addAlert({ symbol: 'NOPE', condition: 'crossing', price: 1 })).toMatchObject({ ok: false });
    expect(alerts().addAlert({ symbol: 'BTCUSDT', condition: 'crossing', price: 0 })).toMatchObject({ ok: false, error: 'Enter a price above zero.' });
    expect(selectActiveAlertCount(alerts())).toBe(2);
  });

  it('marks, re-arms, removes and clears alerts', () => {
    const result = alerts().addAlert({ symbol: 'BTCUSDT', condition: 'crossing', price: 200, basePrice: 190 });
    if (!result.ok) throw new Error('not added');
    alerts().markTriggered(result.id, 201, 1000);
    expect(alerts().alerts[0]).toMatchObject({ status: 'triggered', triggeredAt: 1000, triggeredPrice: 201 });
    expect(selectActiveAlertCount(alerts())).toBe(0);

    alerts().rearmAlert(result.id, 205);
    expect(alerts().alerts[0]).toMatchObject({ status: 'active', basePrice: 205, triggeredAt: null, triggeredPrice: null });

    alerts().markTriggered(result.id, 199, 2000);
    alerts().clearTriggered();
    expect(alerts().alerts).toEqual([]);

    const again = alerts().addAlert({ symbol: 'BTCUSDT', condition: 'crossing', price: 200 });
    if (!again.ok) throw new Error('not added');
    alerts().removeAlert(again.id);
    expect(alerts().alerts).toEqual([]);
  });

  it('caps the number of alerts', () => {
    for (let i = 0; i < MAX_ALERTS; i++) alerts().addAlert({ symbol: 'BTCUSDT', condition: 'above', price: 100 + i });
    expect(alerts().addAlert({ symbol: 'BTCUSDT', condition: 'above', price: 1 })).toMatchObject({ ok: false });
  });

  it('repairs persisted alerts', () => {
    const good: PriceAlert = {
      id: 'a1',
      symbol: 'BTCUSDT',
      condition: 'crossing-up',
      price: 200,
      message: 'hi',
      notify: true,
      basePrice: 190,
      createdAt: 5,
      status: 'active',
      triggeredAt: null,
      triggeredPrice: null,
    };
    const repaired = sanitizeAlerts({
      alerts: [good, { ...good }, { ...good, id: 'a2', symbol: 'NOPE' }, { ...good, id: 'a3', price: -1 }, { ...good, id: 'a4', condition: 'sideways', notify: 'yes' }, 'junk'],
    });
    expect(repaired.map((alert) => alert.id)).toEqual(['a1', 'a4']);
    expect(repaired[1]).toMatchObject({ condition: 'crossing', notify: false });
    expect(sanitizeAlerts(null)).toEqual([]);
  });
});

describe('startAlertMonitoring', () => {
  let stops: (() => void)[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-02T15:00:00Z'));
    localStorage.clear();
    fakeMarket.reset();
    resetQuoteService();
    resetAlertsStore();
    stops = [];
  });

  afterEach(() => {
    for (const stop of stops) stop();
    resetQuoteService();
    vi.useRealTimers();
  });

  it('fires a crossing alert once when the quote crosses its level, and tells listeners', () => {
    const fired: [string, number][] = [];
    stops.push(onAlertTriggered((alert, price) => fired.push([alert.symbol, price])));
    fakeMarket.setQuote('BTCUSDT', { price: 190 });
    alerts().addAlert({ symbol: 'BTCUSDT', condition: 'crossing-up', price: 200, basePrice: 190 });
    stops.push(startAlertMonitoring());

    fakeMarket.setQuote('BTCUSDT', { price: 195 });
    tick();
    expect(alerts().alerts[0].status).toBe('active');

    fakeMarket.setQuote('BTCUSDT', { price: 200.5 });
    tick();
    expect(alerts().alerts[0]).toMatchObject({ status: 'triggered', triggeredPrice: 200.5 });
    expect(fired).toEqual([['BTCUSDT', 200.5]]);

    // Fired alerts stay fired.
    fakeMarket.setQuote('BTCUSDT', { price: 190 });
    tick();
    fakeMarket.setQuote('BTCUSDT', { price: 205 });
    tick();
    expect(fired).toHaveLength(1);
  });

  it('fires a level alert at start-up when the price is already past it', () => {
    fakeMarket.setQuote('ETHUSDT', { price: 420 });
    alerts().addAlert({ symbol: 'ETHUSDT', condition: 'above', price: 400 });
    stops.push(startAlertMonitoring());
    expect(alerts().alerts[0].status).toBe('triggered');
  });

  it('watches alerts added later and starts a re-armed alert from its new base price', () => {
    fakeMarket.setQuote('SOLUSDT', { price: 100 });
    stops.push(startAlertMonitoring());
    const result = alerts().addAlert({ symbol: 'SOLUSDT', condition: 'crossing', price: 110, basePrice: 100 });
    if (!result.ok) throw new Error('not added');

    fakeMarket.setQuote('SOLUSDT', { price: 111 });
    tick();
    expect(alerts().alerts[0].status).toBe('triggered');

    alerts().rearmAlert(result.id, 111);
    fakeMarket.setQuote('SOLUSDT', { price: 112 });
    tick();
    expect(alerts().alerts[0].status).toBe('active');
    fakeMarket.setQuote('SOLUSDT', { price: 109 });
    tick();
    expect(alerts().alerts[0].status).toBe('triggered');
  });
});

import { rangeRatio } from './RangeBar';
import { describeSession, sessionHours } from './session';

const at = (iso: string): number => Date.parse(iso);

describe('describeSession', () => {
  it('counts down to the close while a session is open', () => {
    expect(describeSession('us-equity', true, at('2026-12-10T17:50:00Z'))).toEqual({ open: true, label: 'Market open', detail: 'closes in 3h 10m' });
    expect(describeSession('fx', true, at('2026-12-10T17:50:00Z'))).toEqual({ open: true, label: 'Market open', detail: 'closes in 1d 4h' });
  });

  it('counts down to the open while a session is closed', () => {
    expect(describeSession('us-equity', false, at('2026-12-10T00:10:00Z'))).toEqual({ open: false, label: 'Market closed', detail: 'opens in 14h 20m' });
    // Friday evening: the next open is Monday.
    expect(describeSession('us-equity', false, at('2026-12-11T21:30:00Z')).detail).toBe('opens in 2d 17h');
    expect(describeSession('fx', false, at('2026-12-12T12:00:00Z')).detail).toBe('opens in 1d 10h');
  });

  it('never shows a seconds countdown that a once-a-minute refresh would leave stale', () => {
    expect(describeSession('us-equity', true, at('2026-12-10T20:59:30Z')).detail).toBe('closes in less than a minute');
    expect(describeSession('us-equity', true, at('2026-12-10T20:58:30Z')).detail).toBe('closes in 1m');
  });

  it('says nothing about timing when the quote and the clock disagree at a boundary', () => {
    // The clock says the session is open (next change is the close), the quote still says closed.
    expect(describeSession('us-equity', false, at('2026-12-10T14:30:00Z'))).toEqual({ open: false, label: 'Market closed', detail: '' });
  });

  it('treats crypto as always open', () => {
    expect(describeSession('crypto', true, at('2026-12-12T12:00:00Z'))).toEqual({ open: true, label: 'Market open', detail: 'Trades around the clock' });
  });
});

describe('sessionHours', () => {
  const now = at('2026-12-10T17:50:00Z');

  it('states the regular hours in exchange time', () => {
    expect(sessionHours('us-equity', now).exchange).toBe('Mon–Fri 09:30–16:00 New York time');
    expect(sessionHours('fx', now).exchange).toBe('Sun 17:00 – Fri 17:00 New York time');
    expect(sessionHours('crypto', now)).toEqual({ exchange: 'Every day, around the clock', local: null });
  });

  it('adds the same hours in the viewer’s time zone', () => {
    const offsetMinutes = -new Date(at('2026-12-07T14:30:00Z')).getTimezoneOffset();
    const local = sessionHours('us-equity', now).local ?? '';
    expect(local).toMatch(/^[A-Z][a-z]{2}–[A-Z][a-z]{2} \d{2}:\d{2}–\d{2}:\d{2} your time \(UTC/);
    if (offsetMinutes === 0) expect(local).toBe('Mon–Fri 14:30–21:00 your time (UTC)');
    expect(sessionHours('fx', now).local).toMatch(/^[A-Z][a-z]{2} \d{2}:\d{2} – [A-Z][a-z]{2} \d{2}:\d{2} your time \(UTC/);
  });
});

describe('rangeRatio', () => {
  it('places the current price between low and high, clamped to the track', () => {
    expect(rangeRatio(100, 200, 150)).toBe(0.5);
    expect(rangeRatio(100, 200, 100)).toBe(0);
    expect(rangeRatio(100, 200, 260)).toBe(1);
    expect(rangeRatio(100, 200, 40)).toBe(0);
  });

  it('centres the marker when the range has no width or the price is unknown', () => {
    expect(rangeRatio(100, 100, 100)).toBe(0.5);
    expect(rangeRatio(100, 200, Number.NaN)).toBe(0.5);
  });
});

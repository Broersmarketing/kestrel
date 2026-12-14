import { SESSION_HOURS, isMarketOpen, nextSessionChange } from './sessions';

describe('isMarketOpen', () => {
  it('follows New York time for US stocks, in winter and in summer', () => {
    // Winter (EST, UTC-5): 09:30 New York is 14:30 UTC.
    expect(isMarketOpen('us-equity', Date.UTC(2026, 11, 10, 14, 29))).toBe(false);
    expect(isMarketOpen('us-equity', Date.UTC(2026, 11, 10, 14, 30))).toBe(true);
    expect(isMarketOpen('us-equity', Date.UTC(2026, 11, 10, 20, 59))).toBe(true);
    expect(isMarketOpen('us-equity', Date.UTC(2026, 11, 10, 21, 0))).toBe(false);
    // Summer (EDT, UTC-4): 09:30 New York is 13:30 UTC.
    expect(isMarketOpen('us-equity', Date.UTC(2026, 6, 8, 13, 30))).toBe(true);
    expect(isMarketOpen('us-equity', Date.UTC(2026, 6, 8, 20, 0))).toBe(false);
    // Weekend.
    expect(isMarketOpen('us-equity', Date.UTC(2026, 11, 12, 16, 0))).toBe(false);
  });

  it('keeps forex open from Sunday 17:00 to Friday 17:00 New York time', () => {
    expect(isMarketOpen('fx', Date.UTC(2026, 11, 13, 21, 59))).toBe(false); // Sunday 16:59
    expect(isMarketOpen('fx', Date.UTC(2026, 11, 13, 22, 0))).toBe(true); // Sunday 17:00
    expect(isMarketOpen('fx', Date.UTC(2026, 11, 9, 3, 0))).toBe(true); // midweek night
    expect(isMarketOpen('fx', Date.UTC(2026, 11, 11, 21, 59))).toBe(true); // Friday 16:59
    expect(isMarketOpen('fx', Date.UTC(2026, 11, 11, 22, 0))).toBe(false); // Friday 17:00
    expect(isMarketOpen('fx', Date.UTC(2026, 11, 12, 12, 0))).toBe(false); // Saturday
  });

  it('is always open for crypto and rejects unknown sessions', () => {
    expect(isMarketOpen('crypto', Date.UTC(2026, 11, 12, 12, 0))).toBe(true);
    expect(() => isMarketOpen('lunar' as never, 0)).toThrow();
  });
});

describe('nextSessionChange', () => {
  it('finds the close while open and the next open while closed', () => {
    expect(nextSessionChange('us-equity', Date.UTC(2026, 11, 10, 16, 0))).toEqual({ at: Date.UTC(2026, 11, 10, 21, 0), opens: false });
    expect(nextSessionChange('us-equity', Date.UTC(2026, 11, 10, 22, 0))).toEqual({ at: Date.UTC(2026, 11, 11, 14, 30), opens: true });
    // Friday evening: the next open is Monday.
    expect(nextSessionChange('us-equity', Date.UTC(2026, 11, 11, 22, 0))).toEqual({ at: Date.UTC(2026, 11, 14, 14, 30), opens: true });
  });

  it('is strictly after the given time and handles forex and crypto', () => {
    expect(nextSessionChange('us-equity', Date.UTC(2026, 11, 10, 14, 30))).toEqual({ at: Date.UTC(2026, 11, 10, 21, 0), opens: false });
    expect(nextSessionChange('fx', Date.UTC(2026, 11, 12, 12, 0))).toEqual({ at: Date.UTC(2026, 11, 13, 22, 0), opens: true });
    expect(nextSessionChange('fx', Date.UTC(2026, 11, 9, 12, 0))).toEqual({ at: Date.UTC(2026, 11, 11, 22, 0), opens: false });
    expect(nextSessionChange('crypto', 0)).toBeNull();
  });

  it('follows the daylight-saving change', () => {
    // Clocks in New York go forward on Sunday 14 March 2027: Monday opens at 13:30 UTC.
    expect(nextSessionChange('us-equity', Date.UTC(2027, 2, 12, 22, 0))).toEqual({ at: Date.UTC(2027, 2, 15, 13, 30), opens: true });
  });

  it('describes every session', () => {
    expect(Object.keys(SESSION_HOURS).sort()).toEqual(['crypto', 'fx', 'us-equity']);
  });
});

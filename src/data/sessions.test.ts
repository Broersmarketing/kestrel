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

  it('finds none past the last instant a date can hold, rather than failing', () => {
    expect(nextSessionChange('us-equity', 8.64e15)).toBeNull();
    expect(nextSessionChange('us-equity', 8.64e15 - 1000)).toBeNull();
    expect(nextSessionChange('jpx', 8.64e15 - 30 * 60_000)).toBeNull();
    expect(nextSessionChange('fx', Number.MAX_VALUE)).toBeNull();
    // At the other end there is a next one as anywhere else.
    expect(nextSessionChange('us-equity', -8.64e15)?.at).toBeGreaterThan(-8.64e15);
  });

  it('follows the daylight-saving change', () => {
    // Clocks in New York go forward on Sunday 14 March 2027: Monday opens at 13:30 UTC.
    expect(nextSessionChange('us-equity', Date.UTC(2027, 2, 12, 22, 0))).toEqual({ at: Date.UTC(2027, 2, 15, 13, 30), opens: true });
  });

  it('lands on the right minute across a daylight-saving change, in either direction and hemisphere', () => {
    // Amsterdam goes from UTC+1 to UTC+2 on Sunday 29 March 2026.
    expect(nextSessionChange('ams', Date.UTC(2026, 2, 27, 17, 0))).toEqual({ at: Date.UTC(2026, 2, 30, 7, 0), opens: true });
    expect(nextSessionChange('ams', Date.UTC(2026, 2, 30, 7, 30))).toEqual({ at: Date.UTC(2026, 2, 30, 15, 30), opens: false });
    // London goes back from UTC+1 to UTC on Sunday 25 October 2026.
    expect(nextSessionChange('lse', Date.UTC(2026, 9, 23, 16, 0))).toEqual({ at: Date.UTC(2026, 9, 26, 8, 0), opens: true });
    // Sydney and Auckland go back an hour on Sunday 5 April 2026.
    expect(nextSessionChange('asx', Date.UTC(2026, 3, 3, 6, 0))).toEqual({ at: Date.UTC(2026, 3, 6, 0, 0), opens: true });
    expect(nextSessionChange('nze', Date.UTC(2026, 3, 3, 5, 0))).toEqual({ at: Date.UTC(2026, 3, 5, 22, 0), opens: true });
    // Forex opens Sunday 17:00 New York time, which is 21:00 UTC once New York is on summer time.
    expect(nextSessionChange('fx', Date.UTC(2026, 2, 7, 12, 0))).toEqual({ at: Date.UTC(2026, 2, 8, 21, 0), opens: true });
  });

  it('crosses a weekend and a midday break without missing a change', () => {
    // Tokyo on Friday evening: Monday 09:00; then the break, the reopening and the close.
    let at = Date.UTC(2026, 11, 11, 8, 0);
    const changes: { at: number; opens: boolean }[] = [];
    for (let i = 0; i < 4; i += 1) {
      const change = nextSessionChange('jpx', at);
      if (!change) break;
      changes.push(change);
      at = change.at;
    }
    expect(changes).toEqual([
      { at: Date.UTC(2026, 11, 14, 0, 0), opens: true },
      { at: Date.UTC(2026, 11, 14, 2, 30), opens: false },
      { at: Date.UTC(2026, 11, 14, 3, 30), opens: true },
      { at: Date.UTC(2026, 11, 14, 6, 30), opens: false },
    ]);
  });

  it('describes every session', () => {
    expect(Object.keys(SESSION_HOURS)).toEqual(expect.arrayContaining(['crypto', 'fx', 'us-equity', 'ams', 'lse', 'jpx']));
    expect(SESSION_HOURS['us-equity']).toBe('Monday to Friday, 09:30–16:00 New York time');
    expect(SESSION_HOURS.ams).toBe('Monday to Friday, 09:00–17:30 Amsterdam time');
    expect(SESSION_HOURS.jpx).toBe('Monday to Friday, 09:00–15:30, closed 11:30–12:30 Tokyo time');
    expect(SESSION_HOURS.sau).toBe('Sunday to Thursday, 10:00–15:00 Riyadh time');
  });
});

describe('exchanges outside the US', () => {
  it('follows each exchange in its own time zone, daylight saving included', () => {
    // Amsterdam in winter (CET, UTC+1): 09:00–17:30 is 08:00–16:30 UTC.
    expect(isMarketOpen('ams', Date.UTC(2026, 11, 14, 7, 59))).toBe(false);
    expect(isMarketOpen('ams', Date.UTC(2026, 11, 14, 8, 0))).toBe(true);
    expect(isMarketOpen('ams', Date.UTC(2026, 11, 14, 16, 29))).toBe(true);
    expect(isMarketOpen('ams', Date.UTC(2026, 11, 14, 16, 30))).toBe(false);
    // In summer (CEST, UTC+2) an hour earlier in UTC.
    expect(isMarketOpen('ams', Date.UTC(2026, 6, 8, 7, 0))).toBe(true);
    // London in winter is on UTC.
    expect(nextSessionChange('lse', Date.UTC(2026, 11, 14, 6, 0))).toEqual({ at: Date.UTC(2026, 11, 14, 8, 0), opens: true });
  });

  it('closes for the midday break where the exchange has one', () => {
    // Tokyo (UTC+9, no daylight saving): the morning session ends at 11:30, 02:30 UTC.
    expect(isMarketOpen('jpx', Date.UTC(2026, 11, 14, 2, 29))).toBe(true);
    expect(isMarketOpen('jpx', Date.UTC(2026, 11, 14, 2, 45))).toBe(false);
    expect(nextSessionChange('jpx', Date.UTC(2026, 11, 14, 1, 0))).toEqual({ at: Date.UTC(2026, 11, 14, 2, 30), opens: false });
    expect(nextSessionChange('jpx', Date.UTC(2026, 11, 14, 2, 40))).toEqual({ at: Date.UTC(2026, 11, 14, 3, 30), opens: true });
  });

  it('finds closes that are not on a quarter hour, and weeks that start on Sunday', () => {
    // Sydney (AEDT, UTC+11 in December) closes at 16:12, 05:12 UTC.
    expect(nextSessionChange('asx', Date.UTC(2026, 11, 14, 1, 0))).toEqual({ at: Date.UTC(2026, 11, 14, 5, 12), opens: false });
    // Riyadh (UTC+3) trades Sunday to Thursday: after Thursday's close the next open is Sunday 10:00.
    expect(nextSessionChange('sau', Date.UTC(2026, 11, 17, 13, 0))).toEqual({ at: Date.UTC(2026, 11, 20, 7, 0), opens: true });
    expect(isMarketOpen('sau', Date.UTC(2026, 11, 18, 9, 0))).toBe(false); // Friday
  });
});

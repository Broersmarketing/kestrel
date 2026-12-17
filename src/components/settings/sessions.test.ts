import { describeSessions } from './sessions';

// A Wednesday in winter: no daylight-saving time in New York or Berlin.
const NOW = Date.UTC(2026, 0, 14, 12, 0);

describe('describeSessions', () => {
  it('gives the regular hours in New York time', () => {
    const sessions = describeSessions(NOW, 'UTC');
    expect(sessions.map((session) => session.id)).toEqual(['us-equity', 'fx', 'crypto']);
    expect(sessions[0].exchange).toBe('Mon–Fri 09:30–16:00');
    expect(sessions[1].exchange).toBe('Sun 17:00 – Fri 17:00');
    expect(sessions[2].exchange).toBe('Always open');
    expect(sessions[2].local).toBe('Always open');
  });

  it('converts to the viewer time zone, including the weekday', () => {
    const utc = describeSessions(NOW, 'UTC');
    expect(utc[0].local).toBe('Mon–Fri 14:30–21:00');
    expect(utc[1].local).toBe('Sun 22:00 – Fri 22:00');

    const newYork = describeSessions(NOW, 'America/New_York');
    expect(newYork[0].local).toBe(newYork[0].exchange);
    expect(newYork[1].local).toBe(newYork[1].exchange);

    const tokyo = describeSessions(NOW, 'Asia/Tokyo');
    expect(tokyo[0].local).toBe('Mon–Fri 23:30–06:00');
    expect(tokyo[1].local).toBe('Mon 07:00 – Sat 07:00');
    expect(tokyo[1].exchange).toBe('Sun 17:00 – Fri 17:00');
  });

  it('follows daylight-saving time for the week in question', () => {
    // July: New York is on summer time, so the same exchange hours are an hour earlier in UTC.
    const summer = describeSessions(Date.UTC(2026, 6, 15, 12, 0), 'UTC');
    expect(summer[0].exchange).toBe('Mon–Fri 09:30–16:00');
    expect(summer[0].local).toBe('Mon–Fri 13:30–20:00');
    expect(summer[1].local).toBe('Sun 21:00 – Fri 21:00');
    // A zone without daylight saving sees the hours move.
    expect(describeSessions(Date.UTC(2026, 6, 15, 12, 0), 'Asia/Tokyo')[0].local).toBe('Mon–Fri 22:30–05:00');
  });
});

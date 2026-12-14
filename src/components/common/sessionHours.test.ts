import { formatSessionHours } from './sessionHours';

const NOW = Date.parse('2026-12-10T17:50:00Z');

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('formatSessionHours', () => {
  it('states the hours in a named zone', () => {
    expect(formatSessionHours('us-equity', NOW, 'America/New_York')).toBe('Mon–Fri 09:30–16:00');
    expect(formatSessionHours('us-equity', NOW, 'Europe/Amsterdam')).toBe('Mon–Fri 15:30–22:00');
    expect(formatSessionHours('crypto', NOW)).toBe('Always open');
  });

  it("follows the viewer's zone when the system's changes during a visit", () => {
    // The system's zone is the TZ variable here.
    vi.stubEnv('TZ', 'America/New_York');
    expect(formatSessionHours('us-equity', NOW)).toBe('Mon–Fri 09:30–16:00');
    vi.stubEnv('TZ', 'Europe/Amsterdam');
    expect(formatSessionHours('us-equity', NOW)).toBe('Mon–Fri 15:30–22:00');
    vi.stubEnv('TZ', 'Asia/Tokyo');
    expect(formatSessionHours('us-equity', NOW)).toBe('Mon–Fri 23:30–06:00');
  });
});

import { FALLBACK_CHART_THEME, readChartTheme } from './theme';

describe('readChartTheme', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('style');
  });

  it('returns a complete fallback theme when tokens are not defined', () => {
    const theme = readChartTheme();
    expect(theme).toEqual(FALLBACK_CHART_THEME);
    expect(theme).not.toBe(FALLBACK_CHART_THEME);
    for (const value of Object.values(theme)) {
      expect(typeof value).toBe('string');
      expect(value).not.toBe('');
      expect(value).not.toContain('var(');
    }
  });

  it('removes its probe element', () => {
    const before = document.documentElement.childElementCount;
    const host = document.createElement('div');
    document.body.appendChild(host);
    readChartTheme(host);
    expect(host.childElementCount).toBe(0);
    readChartTheme();
    expect(document.documentElement.childElementCount).toBe(before);
    host.remove();
  });

  it('resolves tokens through a probe element, including nested var()', () => {
    // Emulate a browser cascade: custom properties on the host, var() resolved on the probe.
    const tokens: Record<string, string> = {
      '--chart-bg': '#fdfcfa',
      '--chart-up': 'var(--up)',
      '--up': '#0c7d4c',
      '--chart-area-bottom': 'rgba(168, 95, 0, 0)',
      '--font-mono': 'Menlo, monospace',
      '--text': '#1c1b19',
    };
    const resolve = (value: string): string => {
      const m = /^var\((--[\w-]+)\)$/.exec(value);
      if (!m) return value;
      const next = tokens[m[1]];
      return next === undefined ? '' : resolve(next);
    };
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
      const element = el as HTMLElement;
      const style = {
        getPropertyValue: (name: string) => (tokens[name] === undefined ? '' : resolve(tokens[name])),
        get color() {
          return resolve(element.style.color);
        },
        get fontFamily() {
          return resolve(element.style.fontFamily);
        },
      };
      return style as unknown as CSSStyleDeclaration;
    });

    const theme = readChartTheme();
    expect(theme.background).toBe('#fdfcfa');
    expect(theme.up).toBe('#0c7d4c');
    expect(theme.areaBottom).toBe('rgba(168, 95, 0, 0)');
    expect(theme.text).toBe('#1c1b19');
    expect(theme.monoFontFamily).toBe('Menlo, monospace');
    // Tokens that are not defined keep their fallback.
    expect(theme.down).toBe(FALLBACK_CHART_THEME.down);
    expect(theme.fontFamily).toBe(FALLBACK_CHART_THEME.fontFamily);
  });

  it('never throws when style resolution fails', () => {
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => {
      throw new Error('no styles here');
    });
    expect(readChartTheme()).toEqual(FALLBACK_CHART_THEME);
  });
});

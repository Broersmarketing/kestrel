// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { handleYahooRequest, upstreamUrl } from './yahooProxy.js';

const SITE = 'https://kestrel.example';

describe('upstreamUrl', () => {
  it('maps the three endpoints the app uses onto Yahoo, keeping path encoding and query', () => {
    expect(upstreamUrl(`${SITE}/api/yahoo/v8/finance/chart/%5EGSPC?interval=1d&range=1y&includePrePost=false&events=`)).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1d&range=1y&includePrePost=false&events=',
    );
    expect(upstreamUrl(`${SITE}/api/yahoo/v8/finance/spark?symbols=AAPL,EURUSD%3DX&range=1d&interval=5m`)).toBe(
      'https://query1.finance.yahoo.com/v8/finance/spark?symbols=AAPL,EURUSD%3DX&range=1d&interval=5m',
    );
    expect(upstreamUrl(`${SITE}/api/yahoo/v1/finance/search?q=shell&quotesCount=20`)).toBe(
      'https://query1.finance.yahoo.com/v1/finance/search?q=shell&quotesCount=20',
    );
  });

  it('refuses every other path', () => {
    for (const path of [
      '/api/yahoo',
      '/api/yahoo/',
      '/api/yahoo/v7/finance/quote?symbols=AAPL',
      '/api/yahoo/v8/finance/chart/',
      '/api/yahoo/v8/finance/chart/AAPL/extra',
      '/api/yahoo/v8/finance/chart/../../v7/finance/quote',
      '/api/yahoo/v1/test/getcrumb',
      '/api/other/v8/finance/spark',
      '/api/yahooX/v8/finance/spark',
    ]) {
      expect(upstreamUrl(SITE + path), path).toBeNull();
    }
    expect(upstreamUrl('not a url')).toBeNull();
  });
});

describe('handleYahooRequest', () => {
  it('forwards an allowed GET without browser headers and passes back status, type and body', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"spark":{}}', { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'A=1' } }));
    const request = new Request(`${SITE}/api/yahoo/v8/finance/spark?symbols=AAPL`, { headers: { cookie: 'mine=1', origin: SITE } });
    const response = await handleYahooRequest(request, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [target, init] = fetchImpl.mock.calls[0];
    expect(target).toBe('https://query1.finance.yahoo.com/v8/finance/spark?symbols=AAPL');
    expect(init.headers).toEqual({ accept: 'application/json', 'user-agent': 'Mozilla/5.0' });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.text()).toBe('{"spark":{}}');
  });

  it("passes Yahoo's error statuses through, so the app can classify them", async () => {
    const fetchImpl = async () => new Response('Too Many Requests', { status: 429, headers: { 'content-type': 'text/plain' } });
    const response = await handleYahooRequest(new Request(`${SITE}/api/yahoo/v1/finance/search?q=a`), fetchImpl);
    expect(response.status).toBe(429);
  });

  it('answers 404 for a path it does not forward, without calling Yahoo', async () => {
    const fetchImpl = vi.fn();
    const response = await handleYahooRequest(new Request(`${SITE}/api/yahoo/v7/finance/quote?symbols=AAPL`), fetchImpl);
    expect(response.status).toBe(404);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('answers 405 for anything but GET and HEAD', async () => {
    const fetchImpl = vi.fn();
    const response = await handleYahooRequest(new Request(`${SITE}/api/yahoo/v8/finance/spark?symbols=AAPL`, { method: 'POST', body: 'x' }), fetchImpl);
    expect(response.status).toBe(405);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('answers 502 when Yahoo cannot be reached', async () => {
    const fetchImpl = async () => {
      throw new TypeError('fetch failed');
    };
    const response = await handleYahooRequest(new Request(`${SITE}/api/yahoo/v8/finance/spark?symbols=AAPL`), fetchImpl);
    expect(response.status).toBe(502);
  });
});

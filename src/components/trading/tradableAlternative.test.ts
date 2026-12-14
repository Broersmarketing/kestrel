import { searchWorldwide } from '../../data';
import { installFakeSources } from '../../data/testing';
import type { FakeSources } from '../../data/testing';
import { tradableAlternative } from './ticketModel';

let fake: FakeSources;

beforeEach(() => {
  fake = installFakeSources();
});

afterEach(() => {
  fake.uninstall();
});

describe('tradableAlternative, for a listing abroad', () => {
  it("offers the same company's US listing, however its name begins or ends", async () => {
    // 'The Toronto-Dominion Bank' in Toronto, 'Toronto Dominion Bank (The)' in New York: hundreds
    // of names start with 'The'.
    await searchWorldwide('toronto');
    expect(tradableAlternative({ symbol: 'TD.TO' })).toMatchObject({ related: true, symbol: { symbol: 'TD' } });
    // 'Shell plc' in London, 'Shell PLC ADR' in New York.
    await searchWorldwide('shell');
    expect(tradableAlternative({ symbol: 'SHEL.L' })).toMatchObject({ related: true, symbol: { symbol: 'SHEL' } });
    await searchWorldwide('toyota');
    expect(tradableAlternative({ symbol: '7203.T' })).toMatchObject({ related: true, symbol: { symbol: 'TM' } });
    // 'ASML Holding N.V.' on both: the US listing, not the hedged fund named after it.
    await searchWorldwide('asml');
    expect(tradableAlternative({ symbol: 'ASML.AS' })).toMatchObject({ related: true, symbol: { symbol: 'ASML' } });
  });

  it('falls back to a broad fund, flagged as unrelated, when the company has no US listing', async () => {
    await searchWorldwide('cspx');
    expect(tradableAlternative({ symbol: 'CSPX.L' })).toMatchObject({ related: false, symbol: { symbol: 'SPY' } });
  });
});

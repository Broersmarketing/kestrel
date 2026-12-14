import { matchRange, splitMatch } from './highlight';

describe('matchRange', () => {
  it('finds a case-insensitive match', () => {
    expect(matchRange('AAPL', 'aa')).toEqual([0, 2]);
    expect(matchRange('Apple Inc.', 'APP')).toEqual([0, 3]);
  });

  it('prefers the start of a word over an earlier match inside a word', () => {
    expect(matchRange('Bank of America', 'a')).toEqual([8, 9]);
    expect(matchRange('Bitcoin / US Dollar', 'do')).toEqual([13, 15]);
  });

  it('falls back to a match inside a word', () => {
    expect(matchRange('Microsoft', 'soft')).toEqual([5, 9]);
  });

  it('ignores spaces, slashes and dashes on both sides', () => {
    expect(matchRange('EURUSD', 'eur/usd')).toEqual([0, 6]);
    expect(matchRange('Euro / US Dollar', 'eurous')).toEqual([0, 9]);
    expect(matchRange('BTCUSD', 'btc-usd')).toEqual([0, 6]);
  });

  it('returns null without a match or without a query', () => {
    expect(matchRange('AAPL', 'xyz')).toBeNull();
    expect(matchRange('AAPL', '')).toBeNull();
    expect(matchRange('AAPL', ' / ')).toBeNull();
  });
});

describe('splitMatch', () => {
  it('splits the text around the match', () => {
    expect(splitMatch('Microsoft Corporation', 'corp')).toEqual(['Microsoft ', 'Corp', 'oration']);
  });

  it('returns the whole text when nothing matches', () => {
    expect(splitMatch('Tesla', 'q')).toEqual(['Tesla', '', '']);
  });
});

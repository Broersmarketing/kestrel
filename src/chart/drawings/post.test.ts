import { parsePostLink } from './post';

describe('parsePostLink', () => {
  it('reads links to posts on x.com and twitter.com, with or without a scheme', () => {
    const expected = { handle: 'jack', id: '20', url: 'https://x.com/jack/status/20' };
    expect(parsePostLink('https://x.com/jack/status/20')).toEqual(expected);
    expect(parsePostLink('  https://twitter.com/jack/status/20?s=46&t=abc ')).toEqual(expected);
    expect(parsePostLink('x.com/jack/status/20')).toEqual(expected);
    expect(parsePostLink('http://www.twitter.com/jack/statuses/20/photo/1')).toEqual(expected);
    expect(parsePostLink('https://mobile.x.com/jack/status/20#top')).toEqual(expected);
  });

  it('refuses everything else', () => {
    expect(parsePostLink('')).toBeNull();
    expect(parsePostLink(undefined)).toBeNull();
    expect(parsePostLink('https://x.com/jack')).toBeNull();
    expect(parsePostLink('https://example.com/jack/status/20')).toBeNull();
    expect(parsePostLink('https://x.com.evil.example/jack/status/20')).toBeNull();
    expect(parsePostLink('javascript:alert(1)//x.com/jack/status/20')).toBeNull();
    expect(parsePostLink('https://x.com/jack/status/abc')).toBeNull();
    expect(parsePostLink(`https://x.com/jack/status/20?${'a'.repeat(400)}`)).toBeNull();
  });
});

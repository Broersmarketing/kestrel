import type { PostLink } from '../../../chart/drawings/post';
import { MAX_DRAWING_TEXT } from '../../../chart/drawings/types';
import { fetchPost, postText, readEmbed } from './postEmbed';

const LINK: PostLink = { handle: 'jack', id: '20', url: 'https://x.com/jack/status/20' };

/** The answer X's embed endpoint gives for LINK. */
const ANSWER = {
  url: 'https://x.com/jack/status/20',
  author_name: 'jack',
  html: '<blockquote class="twitter-tweet" data-dnt="true"><p lang="en" dir="ltr">just setting up my twttr</p>&mdash; jack (@jack) <a href="https://x.com/jack/status/20?ref_src=twsrc%5Etfw">March 21, 2006</a></blockquote>\n\n',
  type: 'rich',
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('readEmbed', () => {
  it('reads the author line and what the post says', () => {
    expect(readEmbed(ANSWER, LINK)).toEqual({ author: 'jack (@jack) · March 21, 2006', text: 'just setting up my twttr' });
  });

  it('keeps line breaks and the text of links, and nothing else of the markup', () => {
    const html =
      '<blockquote><p>Line one<br>line two <a href="https://t.co/x">$AAPL</a><img src="x" onerror="window.hacked = true"><script>window.hacked = true</script></p>&mdash; Name (@jack) <a href="https://x.com/jack/status/20">May 1, 2026</a></blockquote>';
    const content = readEmbed({ html, author_name: '  Some Name ' }, LINK);
    expect(content).toEqual({ author: 'Some Name (@jack) · May 1, 2026', text: 'Line one\nline two $AAPL' });
    expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined();
  });

  it('falls back to the handle, and is null for anything that is not an embed', () => {
    expect(readEmbed({ html: '<blockquote><p>Hi</p></blockquote>' }, LINK)).toEqual({ author: 'jack (@jack)', text: 'Hi' });
    expect(readEmbed({ html: '<p>No quote</p>' }, LINK)).toBeNull();
    expect(readEmbed({ html: 7 }, LINK)).toBeNull();
    expect(readEmbed(null, LINK)).toBeNull();
    expect(readEmbed('text', LINK)).toBeNull();
  });
});

describe('postText', () => {
  it('puts the author on the first line and the post below it', () => {
    expect(postText({ author: 'jack  (@jack)\n· March 21, 2006', text: '  just setting up\nmy twttr ' })).toBe(
      'jack (@jack) · March 21, 2006\njust setting up\nmy twttr',
    );
  });

  it('cuts a post that is longer than a drawing keeps', () => {
    const text = postText({ author: 'jack (@jack)', text: 'word '.repeat(MAX_DRAWING_TEXT) });
    expect(text).toHaveLength(MAX_DRAWING_TEXT);
    expect(text.endsWith('…')).toBe(true);
    expect(text.startsWith('jack (@jack)\nword word')).toBe(true);
  });
});

describe('fetchPost', () => {
  it('asks X for the post with nothing but its link', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(ANSWER), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchPost(LINK)).resolves.toEqual({ author: 'jack (@jack) · March 21, 2006', text: 'just setting up my twttr' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://publish.x.com/oembed?url=https%3A%2F%2Fx.com%2Fjack%2Fstatus%2F20&omit_script=1&dnt=1');
    expect(init.credentials).toBe('omit');
    expect(init.referrerPolicy).toBe('no-referrer');
  });

  it('is null when the post is gone, the answer is not JSON or the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Not found', { status: 404 })));
    await expect(fetchPost(LINK)).resolves.toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 200 })));
    await expect(fetchPost(LINK)).resolves.toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    await expect(fetchPost(LINK)).resolves.toBeNull();
  });

  it('gives up when X does not answer in time', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          }),
      ),
    );
    const pending = fetchPost(LINK);
    await vi.advanceTimersByTimeAsync(8_000);
    await expect(pending).resolves.toBeNull();
  });
});

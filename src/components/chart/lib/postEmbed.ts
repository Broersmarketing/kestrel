/**
 * Reads what a post on X says, for the post tool, from X's public embed endpoint (no account or
 * key). The request goes straight from the browser to X and carries only the post's link.
 */
import type { PostLink } from '../../../chart/drawings/post';
import { MAX_DRAWING_TEXT } from '../../../chart/drawings/types';

const ENDPOINT = 'https://publish.x.com/oembed';
const TIMEOUT_MS = 8000;

/** What a post drawing keeps of a post: its author line and what it says. */
export interface PostContent {
  /** e.g. "jack (@jack) · March 21, 2006" */
  author: string;
  text: string;
}

/** The text a post drawing stores: the author on the first line, then what the post says. */
export function postText(content: PostContent): string {
  const author = content.author.replace(/\s+/g, ' ').trim();
  const room = Math.max(0, MAX_DRAWING_TEXT - author.length - 1);
  const said = content.text.trim();
  return `${author}\n${said.length > room ? `${said.slice(0, Math.max(0, room - 1))}…` : said}`;
}

/** Pulls the author line and the text out of an embed answer. Null when it is not one. */
export function readEmbed(answer: unknown, link: PostLink): PostContent | null {
  if (typeof answer !== 'object' || answer === null) return null;
  const { html, author_name: authorName } = answer as { html?: unknown; author_name?: unknown };
  if (typeof html !== 'string' || typeof DOMParser !== 'function') return null;
  // Parsed as an inert document: nothing in it loads or runs, and only its text is read.
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n'), 'text/html');
  const quote = doc.querySelector('blockquote');
  if (!quote) return null;
  // Only what a reader would see: the text of a script or a style sheet is not part of the post.
  for (const hidden of Array.from(quote.querySelectorAll('script, style, template'))) hidden.remove();
  const text = (quote.querySelector('p')?.textContent ?? '').trim();
  const links = quote.querySelectorAll(':scope > a');
  const date = (links[links.length - 1]?.textContent ?? '').trim();
  const name = typeof authorName === 'string' && authorName.trim() !== '' ? authorName.trim() : link.handle;
  return { author: `${name} (@${link.handle})${date ? ` · ${date}` : ''}`, text };
}

/** What the post says, or null when X does not answer, the post is gone or private, or we are offline. */
export async function fetchPost(link: PostLink): Promise<PostContent | null> {
  if (typeof fetch !== 'function') return null;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
  try {
    const response = await fetch(`${ENDPOINT}?url=${encodeURIComponent(link.url)}&omit_script=1&dnt=1`, {
      signal: controller?.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) return null;
    return readEmbed(await response.json(), link);
  } catch {
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

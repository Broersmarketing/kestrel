/**
 * Links to posts on X, for the post tool. Pure: no network here.
 */

/** What a post link says about the post. */
export interface PostLink {
  /** Account name without the @. */
  handle: string;
  /** The post's numeric id. */
  id: string;
  /** The link in its canonical form: https://x.com/<handle>/status/<id>. */
  url: string;
}

const POST_LINK = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{1,25})(?:[/?#].*)?$/i;

/**
 * Reads a link to a post on x.com (or twitter.com). Accepts it without a scheme or with http;
 * anything else is null.
 */
export function parsePostLink(raw: unknown): PostLink | null {
  if (typeof raw !== 'string') return null;
  let text = raw.trim();
  if (text === '' || text.length > 300) return null;
  if (/^http:\/\//i.test(text)) text = `https://${text.slice(7)}`;
  else if (!/^https:\/\//i.test(text)) text = `https://${text}`;
  const match = POST_LINK.exec(text);
  if (!match) return null;
  return { handle: match[1], id: match[2], url: `https://x.com/${match[1]}/status/${match[2]}` };
}

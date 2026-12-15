import { useEffect } from 'react';
import { ROUTE_PATHS, useRoute } from '../../app/router';

/** The address the site is published at; the canonical links, robots.txt and sitemap.xml use it. */
export const SITE_URL = 'https://kestrel-sigma-rosy.vercel.app';

/**
 * Keeps the page's canonical link (and og:url) on the address of the page being shown. Every path is
 * served the same index.html, whose link names the home page; without this, search engines would
 * read /charts and /privacy as copies of it. Unknown paths show the home page, so they point there.
 */
export function CanonicalLink() {
  const route = useRoute();
  useEffect(() => {
    const url = SITE_URL + ROUTE_PATHS[route];
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = url;
    document.head.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.setAttribute('content', url);
  }, [route]);
  return null;
}

/**
 * The pages of Kestrel and how to move between them. There are only a handful, so this is a few
 * lines on top of the History API instead of a routing library:
 *
 *   /          home: the welcome page for visitors, a personal start page when signed in
 *   /charts    the workspace
 *   /signup    create an account          /login     log in
 *   /welcome   the preference questions after signing up
 *   /account   preferences, password, sign out, delete the account
 *   /forgot    ask for an email with a link to reset a forgotten password
 *   /reset     choose a new password; the emailed link carries its token after '#'
 *   /verify    confirm an email address, from an emailed link of the same kind
 *   /privacy   what is stored about an account
 *
 * The host must serve index.html for these paths (vercel.json; Vite's servers do it by default).
 */
import { useSyncExternalStore } from 'react';
import type { AnchorHTMLAttributes, MouseEvent, Ref } from 'react';

export type Route = 'home' | 'charts' | 'signup' | 'login' | 'welcome' | 'account' | 'forgot' | 'reset' | 'verify' | 'privacy';

/** The address of each page. */
export const ROUTE_PATHS: Record<Route, string> = {
  home: '/',
  charts: '/charts',
  signup: '/signup',
  login: '/login',
  welcome: '/welcome',
  account: '/account',
  forgot: '/forgot',
  reset: '/reset',
  verify: '/verify',
  privacy: '/privacy',
};

/** The page at a path. Unknown paths are the home page. A trailing slash is ignored. */
export function routeOf(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  const match = (Object.keys(ROUTE_PATHS) as Route[]).find((route) => ROUTE_PATHS[route] === path);
  return match ?? 'home';
}

const listeners = new Set<() => void>();

function currentRoute(): Route {
  return typeof window === 'undefined' ? 'home' : routeOf(window.location.pathname);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

/**
 * Goes to a page. `replace` swaps the current history entry instead of adding one (for redirects,
 * so Back does not land on the page that redirected).
 */
export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  if (typeof window === 'undefined') return;
  const path = ROUTE_PATHS[route];
  if (window.location.pathname !== path) {
    if (options.replace) window.history.replaceState(null, '', path);
    else window.history.pushState(null, '', path);
  }
  for (const listener of Array.from(listeners)) listener();
}

/** Hook: the page being shown. */
export function useRoute(): Route {
  return useSyncExternalStore(subscribe, currentRoute, currentRoute);
}

/** Props for {@link Link}. */
export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: Route;
  ref?: Ref<HTMLAnchorElement>;
}

/**
 * A link to a page of the app. A plain click changes the page without a reload; a modified click
 * (new tab, new window) and a right click are left to the browser, because it is a real link.
 */
export function Link({ to, onClick, children, ref, ...rest }: LinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (rest.target && rest.target !== '_self') return;
    event.preventDefault();
    navigate(to);
  };
  return (
    <a ref={ref} href={ROUTE_PATHS[to]} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}

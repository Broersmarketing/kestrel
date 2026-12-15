import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { logOut, useAccountStore } from '../../account';
import { Link, navigate } from '../../app/router';
import type { Route } from '../../app/router';
import { Icon, Menu, MenuItem, MenuSeparator, cx, toast } from '../../ui';
import type { IconName } from '../../ui';
import { BrandMark } from '../layout/BrandMark';
import './pages.css';

/** Props for {@link LinkButton}. */
export interface LinkButtonProps {
  to: Route;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  trailingIcon?: IconName;
  className?: string;
  children: ReactNode;
}

/** A link to a page that looks like a button: for the actions of a page that lead somewhere else. */
export function LinkButton({ to, variant = 'secondary', size = 'md', trailingIcon, className, children }: LinkButtonProps) {
  return (
    <Link to={to} className={cx('k-btn', `k-btn--${variant}`, `k-btn--${size}`, className)}>
      <span className="k-btn__content">
        <span className="k-btn__label">{children}</span>
        {trailingIcon ? <Icon name={trailingIcon} size={size === 'lg' ? 18 : 16} className="k-btn__icon" /> : null}
      </span>
    </Link>
  );
}

/** Sets the browser tab's title while a page is shown, and puts the previous one back after. */
export function usePageTitle(title: string): void {
  useEffect(() => {
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);
}

/** Signs out, says so, and goes to the home page. */
export async function signOutAndGoHome(): Promise<void> {
  await logOut();
  toast({ title: 'You are logged out', description: 'Your watchlists, drawings and paper trades are still in this browser.' });
  navigate('home');
}

/** The signed-in person's corner of the header: their name, opening a menu with their account. */
export function AccountMenu() {
  const user = useAccountStore((state) => state.user);
  if (!user) return null;
  return (
    <Menu
      label="Your account"
      placement="bottom-end"
      trigger={
        <button type="button" className="k-page__account">
          <span className="k-page__initial" aria-hidden="true">
            {user.name.charAt(0).toUpperCase()}
          </span>
          <span className="k-page__account-name">{user.name}</span>
          <Icon name="chevron-down" size={14} />
        </button>
      }
    >
      <MenuItem icon="sliders" onSelect={() => navigate('account')}>
        Preferences and account
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon="log-out" onSelect={() => void signOutAndGoHome()}>
        Log out
      </MenuItem>
    </Menu>
  );
}

/** Props for {@link PageShell}. */
export interface PageShellProps {
  /** The tab title, without the "– Kestrel" ending. Omit on the home page. */
  title?: string;
  /**
   * What the header offers besides the brand: 'full' links to the charts and to the account (or
   * to log-in and sign-up for a visitor); 'quiet' only the brand, for the sign-up and log-in
   * forms, where other destinations are a distraction.
   */
  nav?: 'full' | 'quiet';
  /** 'narrow' for forms and reading, 'wide' for pages with a chart. Default 'wide'. */
  width?: 'narrow' | 'medium' | 'wide';
  className?: string;
  children: ReactNode;
}

let shellsShown = 0;

/**
 * The frame of every page outside the workspace: a header with the brand and the way to the
 * charts and the account, and one scrolling column for the page. The workspace is a single
 * viewport that never scrolls as a whole (see App.css), so a page scrolls inside this frame.
 */
export function PageShell({ title, nav = 'full', width = 'wide', className, children }: PageShellProps) {
  const status = useAccountStore((state) => state.status);
  const expectedName = useAccountStore((state) => state.expectedName);
  const available = useAccountStore((state) => state.available);
  const mainRef = useRef<HTMLElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);
  usePageTitle(title ? `${title} – Kestrel` : 'Kestrel – market workspace');

  // Moving to another page puts keyboard and screen-reader focus at its start, as a page load
  // would. Not on the first page of a visit: the browser has done it.
  useEffect(() => {
    shellsShown += 1;
    if (shellsShown > 1) mainRef.current?.focus({ preventScroll: true });
  }, []);

  // The header's edge appears once the page has scrolled under it: an observer on a marker at the
  // top of the page, not a scroll listener.
  useEffect(() => {
    const header = headerRef.current;
    const top = topRef.current;
    if (!header || !top || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(([entry]) => {
      header.dataset.scrolled = String(!entry.isIntersecting);
    }, { root: header.parentElement });
    observer.observe(top);
    return () => observer.disconnect();
  }, []);

  const member = status === 'signedIn' || (status === 'checking' && expectedName !== null);
  return (
    <div className={cx('k-page', className)}>
      <div ref={topRef} className="k-page__top" aria-hidden="true" />
      <header ref={headerRef} className="k-page__header">
        <Link to="home" className="k-page__brand" aria-label="Kestrel home">
          <BrandMark className="k-page__mark" />
          <span className="k-page__wordmark">Kestrel</span>
        </Link>
        {nav === 'full' ? (
          <nav className="k-page__nav" aria-label="Kestrel">
            <LinkButton to="charts" variant="ghost">
              Charts
            </LinkButton>
            {status === 'signedIn' ? (
              <AccountMenu />
            ) : member || !available ? null : (
              <>
                <LinkButton to="login" variant="ghost">
                  Log in
                </LinkButton>
                <LinkButton to="signup" variant="primary">
                  Create account
                </LinkButton>
              </>
            )}
          </nav>
        ) : null}
      </header>
      <main ref={mainRef} className="k-page__main" data-width={width} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

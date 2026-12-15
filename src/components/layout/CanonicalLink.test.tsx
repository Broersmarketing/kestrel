import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { navigate } from '../../app/router';
import { CanonicalLink, SITE_URL } from './CanonicalLink';

const canonical = () => document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
const ogUrl = () => document.head.querySelector('meta[property="og:url"]')?.getAttribute('content');

describe('CanonicalLink', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    window.history.replaceState(null, '', '/');
  });

  it('points the canonical link and og:url at the page being shown', () => {
    const meta = document.createElement('meta');
    meta.setAttribute('property', 'og:url');
    document.head.appendChild(meta);
    render(<CanonicalLink />);
    expect(canonical()).toBe(`${SITE_URL}/`);
    act(() => navigate('charts'));
    expect(canonical()).toBe(`${SITE_URL}/charts`);
    expect(ogUrl()).toBe(`${SITE_URL}/charts`);
  });

  it('sends unknown paths to the home page', () => {
    window.history.replaceState(null, '', '/no-such-page');
    render(<CanonicalLink />);
    expect(canonical()).toBe(`${SITE_URL}/`);
  });
});

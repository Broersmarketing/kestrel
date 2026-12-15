import { act, fireEvent, render, screen } from '@testing-library/react';
import { Link, navigate, routeOf, useRoute } from './router';

function Where() {
  return <p data-testid="route">{useRoute()}</p>;
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('router', () => {
  it('maps paths to pages, with unknown paths as the home page', () => {
    expect(routeOf('/')).toBe('home');
    expect(routeOf('/charts')).toBe('charts');
    expect(routeOf('/signup/')).toBe('signup');
    expect(routeOf('/account')).toBe('account');
    expect(routeOf('/forgot')).toBe('forgot');
    expect(routeOf('/reset')).toBe('reset');
    expect(routeOf('/verify')).toBe('verify');
    expect(routeOf('/nothing/here')).toBe('home');
    expect(routeOf('')).toBe('home');
  });

  it('follows navigate, replace and the Back button', () => {
    render(<Where />);
    expect(screen.getByTestId('route')).toHaveTextContent('home');
    const length = window.history.length;

    act(() => navigate('signup'));
    expect(window.location.pathname).toBe('/signup');
    expect(screen.getByTestId('route')).toHaveTextContent('signup');
    expect(window.history.length).toBe(length + 1);

    act(() => navigate('welcome', { replace: true }));
    expect(screen.getByTestId('route')).toHaveTextContent('welcome');
    expect(window.history.length).toBe(length + 1);

    act(() => {
      window.history.replaceState(null, '', '/charts');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByTestId('route')).toHaveTextContent('charts');
  });

  it('renders real links that change the page without a reload on a plain click only', () => {
    render(
      <>
        <Link to="login">Log in</Link>
        <Where />
      </>,
    );
    const link = screen.getByRole('link', { name: 'Log in' });
    expect(link).toHaveAttribute('href', '/login');

    // A click with a modifier key is the browser's (new tab): the app stays where it is.
    const modified = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true });
    link.addEventListener('click', (event) => event.preventDefault(), { once: true }); // keep jsdom from navigating
    fireEvent(link, modified);
    expect(screen.getByTestId('route')).toHaveTextContent('home');

    fireEvent.click(link);
    expect(window.location.pathname).toBe('/login');
    expect(screen.getByTestId('route')).toHaveTextContent('login');
  });
});

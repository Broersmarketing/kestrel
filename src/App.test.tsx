import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { logOut, saveProfile, sendConfirmationLink, sendResetLink, signUp, useAccountStore } from './account';
import { MY_MARKETS_LIST } from './account/apply';
import { installFakeAccounts } from './account/testing';
import type { FakeAccounts } from './account/testing';
import { App } from './App';
import { tokenFromHash } from './components/account/ResetPasswordPage';
import { greeting } from './components/home/MemberHome';
import { resetApp } from './components/common/testing/resetApp';
import { resetFakeCharts } from './components/chart/testing/fakeChart';
import { installFakeSources } from './data/testing';
import type { FakeSources } from './data/testing';
import { useChartStore, useUiStore, useWatchlistStore } from './store';

// The pages draw real charts; in tests the engine is the recording fake, as in ChartArea's tests.
vi.mock('./chart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./chart')>();
  const { createFakeChart } = await import('./components/chart/testing/fakeChart');
  return { ...actual, createChart: createFakeChart };
});

// The workspace has its own tests (AppShell.test.tsx and its panels'); here it only has to appear.
vi.mock('./components/layout/AppShell', () => ({
  AppShell: () => <main aria-label="Workspace" />,
}));

const ROBIN = { name: 'Robin', email: 'robin@example.com', password: 'correct horse battery' };

let accounts: FakeAccounts;
let sources: FakeSources;

beforeEach(() => {
  resetApp();
  resetFakeCharts();
  sources = installFakeSources();
  accounts = installFakeAccounts();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  accounts.uninstall();
  sources.uninstall();
});

/** Opens Kestrel at `path` and waits until it knows whether someone is signed in. */
async function open(path: string): Promise<ReturnType<typeof userEvent.setup>> {
  window.history.replaceState(null, '', path);
  render(<App />);
  await waitFor(() => expect(useAccountStore.getState().status).not.toBe('checking'));
  return userEvent.setup();
}

/** An account that has answered the questions, signed in in this browser. */
async function signedIn(): Promise<void> {
  await signUp(ROBIN);
  await saveProfile({ preferences: { theme: 'dark', palette: 'classic', markets: ['crypto', 'perps'], chart: { symbol: 'BTCUSDT', interval: '1D', chartType: 'candles' } } }, { apply: true });
}

const path = () => window.location.pathname;

describe('the home page', () => {
  it('welcomes a visitor and offers an account or the charts without one', async () => {
    const user = await open('/');
    expect(screen.getByRole('heading', { level: 1, name: 'Every price on this page is real.' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Create account' })[0]).toHaveAttribute('href', '/signup');
    expect(screen.getAllByRole('link', { name: 'Log in' })[0]).toHaveAttribute('href', '/login');
    expect(document.title).toBe('Kestrel – market workspace');

    await user.click(screen.getAllByRole('link', { name: 'Try without an account' })[0]);
    expect(path()).toBe('/charts');
    expect(screen.getByRole('main', { name: 'Workspace' })).toBeInTheDocument();
  });

  it('shows real prices on a tape, a chart to restyle and the look controls to try', async () => {
    const user = await open('/');
    const tape = screen.getByRole('region', { name: 'Prices right now' });
    // One copy of the tape is for people; the copy that closes the loop is hidden from them.
    expect(within(tape).getAllByRole('button').map((button) => button.textContent?.match(/^[A-Z-]+/)?.[0])).toContain('BTC-PERP');
    expect(within(tape).getAllByRole('button', { name: /^BTCUSDT/ })).toHaveLength(1);

    expect(screen.getByRole('heading', { name: '5 chart types, 7 timeframes' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Candles' }));
    await user.click(screen.getByRole('radio', { name: '1 hour' }));
    expect(screen.getByText(/Bitcoin.*1 hour bars/)).toBeInTheDocument();

    const pitch = screen.getByRole('region', { name: 'An account remembers how you like it' });
    await user.click(within(pitch).getByRole('radio', { name: 'Light' }));
    expect(useUiStore.getState().theme).toBe('light');

    await user.click(within(tape).getByRole('button', { name: /^SOLUSDT/ }));
    expect(path()).toBe('/charts');
    expect(useChartStore.getState().symbol).toBe('SOLUSDT');
  });

  it('leaves the account offers out on a site without an account database', async () => {
    accounts.uninstall();
    accounts = installFakeAccounts({ configured: false });
    await open('/');
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Create account' })).not.toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'An account remembers how you like it' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Open the charts' })[0]).toHaveAttribute('href', '/charts');
    expect(screen.getByRole('heading', { name: 'Where the prices come from' })).toBeInTheDocument();
  });

  it('greets someone signed in, with their watchlist and the markets they follow', async () => {
    await signedIn();
    const user = await open('/');
    expect(screen.getByRole('heading', { level: 1, name: `${greeting(Date.now())}, Robin` })).toBeInTheDocument();

    const watchlist = screen.getByRole('region', { name: 'Watchlist' });
    expect(within(watchlist).getByRole('combobox', { name: 'Watchlist to show' })).toHaveTextContent(MY_MARKETS_LIST);
    expect(within(watchlist).getByRole('button', { name: /DOGEUSDT/ })).toBeInTheDocument();

    const followed = screen.getByRole('region', { name: 'Markets you follow' });
    expect(within(followed).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Spot crypto', 'Crypto perpetuals']);

    await user.click(within(watchlist).getByRole('button', { name: /ETHUSDT/ }));
    expect(path()).toBe('/charts');
    expect(useChartStore.getState().symbol).toBe('ETHUSDT');
  });

  it('logs out from the menu under the name', async () => {
    await signedIn();
    const user = await open('/');
    await user.click(screen.getByRole('button', { name: /Robin/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Every price on this page is real.' })).toBeInTheDocument();
    expect(useAccountStore.getState().status).toBe('guest');
    expect(accounts.hasSession()).toBe(false);
  });
});

describe('signing up', () => {
  it('names what is missing before asking the service', async () => {
    const user = await open('/signup');
    accounts.requests.length = 0;
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('Enter your name.')).toBeInTheDocument();
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter a password.')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveFocus();
    expect(accounts.requests).toEqual([]);

    await user.type(screen.getByLabelText('Name'), 'Robin');
    await user.type(screen.getByLabelText('Email address'), 'robin@');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('Enter an email address like name@example.com.')).toBeInTheDocument();
    expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument();
    expect(accounts.requests).toEqual([]);
  });

  it('makes the account, asks the three questions and opens the charts set up that way', async () => {
    const user = await open('/signup');
    await user.type(screen.getByLabelText('Name'), 'Robin');
    await user.type(screen.getByLabelText('Email address'), 'robin@example.com');
    await user.type(screen.getByLabelText('Password'), ROBIN.password);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome, Robin' })).toBeInTheDocument();
    expect(path()).toBe('/welcome');

    await user.click(screen.getByRole('radio', { name: 'Light' }));
    await user.click(screen.getByRole('radio', { name: /Colour-blind safe/ }));
    await user.click(screen.getByRole('checkbox', { name: /Spot crypto/ }));
    await user.click(screen.getByRole('checkbox', { name: /Crypto perpetuals/ }));
    await user.click(screen.getByRole('radio', { name: '1 hour' }));
    expect(screen.getByRole('complementary', { name: 'Preview of your starting chart' })).toHaveTextContent('BTCUSDT');

    await user.click(screen.getByRole('button', { name: 'Save and open the charts' }));
    expect(await screen.findByRole('main', { name: 'Workspace' })).toBeInTheDocument();
    expect(path()).toBe('/charts');

    expect(useAccountStore.getState().user?.preferences).toEqual({
      theme: 'light',
      palette: 'cb',
      markets: ['crypto', 'perps'],
      chart: { symbol: 'BTCUSDT', interval: '1h', chartType: 'candles' },
    });
    expect(useChartStore.getState().interval).toBe('1h');
    expect(useUiStore.getState()).toMatchObject({ theme: 'light', palette: 'cb' });
    const list = useWatchlistStore.getState().lists.find((entry) => entry.name === MY_MARKETS_LIST);
    expect(list?.symbols).toEqual(expect.arrayContaining(['DOGEUSDT', 'BTC-PERP']));
  });

  it('says so under the email field when the address already has an account', async () => {
    await signUp(ROBIN);
    accounts.dropSession();
    useAccountStore.setState({ status: 'guest', user: null });
    const user = await open('/signup');
    await user.type(screen.getByLabelText('Name'), 'Someone else');
    await user.type(screen.getByLabelText('Email address'), 'Robin@Example.com');
    await user.type(screen.getByLabelText('Password'), 'another password');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(screen.getByLabelText('Email address')).toHaveAccessibleDescription(/already/i));
    expect(screen.getByLabelText('Email address')).toHaveFocus();
    expect(path()).toBe('/signup');
  });

  it('shows no form on a site without an account database', async () => {
    accounts.uninstall();
    accounts = installFakeAccounts({ configured: false });
    await open('/signup');
    expect(await screen.findByRole('heading', { name: 'Accounts are not set up on this site yet' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  });

  it('sends a visitor who opens the questions to the sign-up page', async () => {
    await open('/welcome');
    await waitFor(() => expect(path()).toBe('/signup'));
    expect(screen.getByRole('heading', { level: 1, name: 'Create your account' })).toBeInTheDocument();
  });
});

describe('logging in', () => {
  it('refuses a wrong password without saying which part was wrong, then lets the right one in', async () => {
    await signedIn();
    accounts.dropSession();
    useAccountStore.setState({ status: 'guest', user: null });
    const user = await open('/login');

    await user.type(screen.getByLabelText('Email address'), ROBIN.email);
    await user.type(screen.getByLabelText('Password'), 'not the password');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('That email address and password do not match an account.')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveFocus();
    expect(path()).toBe('/login');

    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), ROBIN.password);
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('heading', { level: 1, name: `${greeting(Date.now())}, Robin` })).toBeInTheDocument();
    expect(path()).toBe('/');
  });

  it('shows the password on request', async () => {
    const user = await open('/login');
    const password = screen.getByLabelText('Password');
    expect(password).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('checkbox', { name: 'Show password' }));
    expect(password).toHaveAttribute('type', 'text');
  });
});

describe('a forgotten password', () => {
  /** An account that exists, in a browser that is not signed in to it. */
  async function forgotten(): Promise<void> {
    await signedIn();
    accounts.dropSession();
    useAccountStore.setState({ status: 'guest', user: null });
  }

  it('is offered on the log-in page, and emails a link without saying whether the address is known', async () => {
    await forgotten();
    const user = await open('/login');
    await user.click(await screen.findByRole('link', { name: 'Forgot your password?' }));
    expect(path()).toBe('/forgot');

    await user.click(screen.getByRole('button', { name: 'Email me a link' }));
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
    // The one email so far confirms the address: it was sent when the account was made.
    expect(accounts.mails).toHaveLength(1);

    await user.type(screen.getByLabelText('Email address'), 'nobody@example.com');
    await user.click(screen.getByRole('button', { name: 'Email me a link' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Check your email' })).toBeInTheDocument();
    expect(document.body).toHaveTextContent('If an account uses nobody@example.com, a link to choose a new password is on its way.');
    expect(accounts.mails).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'try again' }));
    const email = screen.getByLabelText('Email address');
    await user.clear(email);
    await user.type(email, ROBIN.email);
    await user.click(screen.getByRole('button', { name: 'Email me a link' }));
    expect(await screen.findByText(ROBIN.email)).toBeInTheDocument();
    expect(accounts.mails).toHaveLength(2);
  });

  it('is replaced through the emailed link, which leaves the address bar at once', async () => {
    await forgotten();
    await sendResetLink(ROBIN.email);
    const user = await open(`/reset#token=${accounts.resetToken()}`);
    expect(screen.getByRole('heading', { level: 1, name: 'Choose a new password' })).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/reset');

    await user.type(screen.getByLabelText('New password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('New password'));
    await user.type(screen.getByLabelText('New password'), 'a brand new password');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText('Password changed')).toBeInTheDocument();
    expect(path()).toBe('/login');

    await user.type(screen.getByLabelText('Email address'), ROBIN.email);
    await user.type(screen.getByLabelText('Password'), 'a brand new password');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('heading', { level: 1, name: `${greeting(Date.now())}, Robin` })).toBeInTheDocument();
  });

  it('says so when the link was used or is missing, and offers a new one', async () => {
    await forgotten();
    await sendResetLink(ROBIN.email);
    const token = accounts.resetToken();
    await sendResetLink(ROBIN.email); // asking again cancels the first link
    const user = await open(`/reset#token=${token}`);
    await user.type(screen.getByLabelText('New password'), 'a brand new password');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'This link no longer works' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Email me a new link' }));
    expect(path()).toBe('/forgot');
  });

  it('asks for the link when the page is opened without one', async () => {
    await open('/reset');
    expect(screen.getByRole('heading', { level: 1, name: 'Open the link from your email' })).toBeInTheDocument();
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
    expect(tokenFromHash('#token=short')).toBeNull();
    expect(tokenFromHash('#token=' + 'a'.repeat(43))).toBe('a'.repeat(43));
    expect(tokenFromHash('#other=1')).toBeNull();
  });

  it('is not offered on a site that cannot send email, and the pages say why', async () => {
    accounts.uninstall();
    accounts = installFakeAccounts({ mail: false });
    await open('/login');
    expect(screen.queryByRole('link', { name: 'Forgot your password?' })).not.toBeInTheDocument();
    expect(screen.getByText(/a forgotten password cannot be reset/)).toBeInTheDocument();
    cleanup();

    await open('/forgot');
    expect(screen.getByRole('heading', { level: 1, name: 'Passwords cannot be reset on this site' })).toBeInTheDocument();
    cleanup();

    await open('/privacy');
    expect(document.body).toHaveTextContent('Kestrel never sends you email.');
    expect(document.body).not.toHaveTextContent('Resend');
  });

  it('is described in the privacy note on a site that can send email', async () => {
    await open('/privacy');
    expect(document.body).toHaveTextContent('Kestrel emails you for two reasons only');
    expect(document.body).toHaveTextContent('sent through Resend');
    expect(screen.getByRole('link', { name: 'robin@broersmarketing.com' })).toHaveAttribute('href', 'mailto:robin@broersmarketing.com');
  });
});

describe('confirming an email address', () => {
  it('is asked for on the start page, and the email can be sent again', async () => {
    await signedIn();
    const user = await open('/');
    const notice = await screen.findByRole('complementary', { name: 'Confirm your email address' });
    expect(notice).toHaveTextContent(`Kestrel emailed a link to ${ROBIN.email}.`);
    expect(accounts.mails).toHaveLength(1);

    await user.click(within(notice).getByRole('button', { name: 'Send the email again' }));
    expect(await within(notice).findByText('Sent. It can take a minute to arrive.')).toBeInTheDocument();
    expect(accounts.mails).toHaveLength(2);
    expect(accounts.mails[1].subject).toBe('Confirm your email address for Kestrel');
  });

  it('happens by opening the emailed link, which leaves the address bar at once', async () => {
    await signedIn();
    await open(`/verify#token=${accounts.verifyToken()}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Your email address is confirmed' })).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(path()).toBe('/verify');
    await waitFor(() => expect(useAccountStore.getState().user?.emailVerified).toBe(true));
    cleanup();

    await open('/');
    expect(screen.queryByRole('complementary', { name: 'Confirm your email address' })).not.toBeInTheDocument();
    cleanup();
    await open('/account');
    expect(await screen.findByText('Confirmed. You log in with this address, and it cannot be changed.')).toBeInTheDocument();
  });

  it('works in a browser that is not signed in, and then offers to log in', async () => {
    await signedIn();
    const token = accounts.verifyToken();
    await logOut();
    await open(`/verify#token=${token}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Your email address is confirmed' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login');
  });

  it('says so when the link was used or replaced, and emails a new one', async () => {
    await signedIn();
    const token = accounts.verifyToken();
    await sendConfirmationLink(); // asking again cancels the first link
    const user = await open(`/verify#token=${token}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'This link no longer works' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Email me a new link' }));
    expect(await screen.findByText('Sent. It can take a minute to arrive.')).toBeInTheDocument();
    expect(accounts.mails).toHaveLength(3);
    cleanup();

    // Opened a second time after it worked: the address is confirmed, which is all there is to say.
    const fresh = accounts.verifyToken();
    await open(`/verify#token=${fresh}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Your email address is confirmed' })).toBeInTheDocument();
    cleanup();
    await open(`/verify#token=${fresh}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Your email address is confirmed' })).toBeInTheDocument();
  });

  it('asks for the link when the page is opened without one, and takes one opened while it shows', async () => {
    await signedIn();
    await open('/verify');
    expect(screen.getByRole('heading', { level: 1, name: 'Open the link from your email' })).toBeInTheDocument();

    // A link opened in the same tab changes only what follows '#': the page is not loaded again.
    act(() => {
      window.location.hash = `token=${accounts.verifyToken()}`;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Your email address is confirmed' })).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('is not asked for on a site that cannot send email', async () => {
    accounts.uninstall();
    accounts = installFakeAccounts({ mail: false });
    await signedIn();
    await open('/');
    expect(await screen.findByRole('heading', { level: 1, name: `${greeting(Date.now())}, Robin` })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Confirm your email address' })).not.toBeInTheDocument();
  });
});

describe('preferences and account', () => {
  it('sends a visitor to the log-in page', async () => {
    await open('/account');
    await waitFor(() => expect(path()).toBe('/login'));
  });

  it('saves a new name', async () => {
    await signedIn();
    const user = await open('/account');
    const name = screen.getByLabelText('Name');
    expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled();
    await user.clear(name);
    await user.type(name, 'Robin B');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await screen.findByText('Name saved')).toBeInTheDocument();
    expect(useAccountStore.getState().user?.name).toBe('Robin B');
    expect(screen.getByLabelText('Email address')).toHaveAttribute('readonly');
  });

  it('saves markets and the starting chart together, and puts them to work here', async () => {
    await signedIn();
    const user = await open('/account');
    const save = screen.getByRole('button', { name: 'Save markets and chart' });
    expect(save).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /Crypto perpetuals/ }));
    await user.click(screen.getByRole('radio', { name: '15 minutes' }));
    expect(screen.getByText('Not saved yet')).toBeInTheDocument();
    await user.click(save);
    expect(await screen.findByText('Preferences saved')).toBeInTheDocument();
    expect(useAccountStore.getState().user?.preferences).toMatchObject({ markets: ['crypto'], chart: { interval: '15m' } });
    expect(useChartStore.getState().interval).toBe('15m');
    expect(screen.queryByText('Not saved yet')).not.toBeInTheDocument();
  });

  it('changes the password only with the current one', async () => {
    await signedIn();
    const user = await open('/account');
    await user.type(screen.getByLabelText('Current password'), 'not the password');
    await user.type(screen.getByLabelText('New password'), 'another password');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    await waitFor(() => expect(screen.getByLabelText('Current password')).toBeInvalid());

    await user.clear(screen.getByLabelText('Current password'));
    await user.type(screen.getByLabelText('Current password'), ROBIN.password);
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Password changed')).toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toHaveValue('');
  });

  it('deletes the account after the password is typed once more', async () => {
    await signedIn();
    const user = await open('/account');
    await user.click(screen.getByRole('button', { name: 'Delete account…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' });

    await user.click(within(dialog).getByRole('button', { name: 'Delete account' }));
    expect(within(dialog).getByText('Enter your password to delete the account.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Your password'), 'not the password');
    await user.click(within(dialog).getByRole('button', { name: 'Delete account' }));
    await waitFor(() => expect(within(dialog).queryByText('Enter your password to delete the account.')).not.toBeInTheDocument());
    expect(useAccountStore.getState().status).toBe('signedIn');

    await user.clear(within(dialog).getByLabelText('Your password'));
    await user.type(within(dialog).getByLabelText('Your password'), ROBIN.password);
    await user.click(within(dialog).getByRole('button', { name: 'Delete account' }));
    expect(await screen.findByText('Your account is deleted')).toBeInTheDocument();
    await waitFor(() => expect(path()).toBe('/'));
    expect(useAccountStore.getState()).toMatchObject({ status: 'guest', user: null });
    expect(accounts.kv.dump().filter(([key]) => !key.startsWith('rate:'))).toEqual([]);
    // What was made in this browser stays.
    expect(useWatchlistStore.getState().lists.some((entry) => entry.name === MY_MARKETS_LIST)).toBe(true);
  });
});

describe('other pages', () => {
  it('has a privacy note that says what is stored', async () => {
    await open('/privacy');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/privacy/i);
    expect(document.body).toHaveTextContent(/email address/i);
    expect(document.title).toMatch(/Kestrel$/);
  });

  it('names its own address as the canonical one, on every page', async () => {
    await open('/privacy');
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe('https://kestrel-sigma-rosy.vercel.app/privacy');
  });

  it('follows the Back button between pages', async () => {
    const user = await open('/');
    await user.click(screen.getAllByRole('link', { name: 'Log in' })[0]);
    expect(screen.getByRole('heading', { level: 1, name: 'Log in' })).toBeInTheDocument();
    act(() => {
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Every price on this page is real.' })).toBeInTheDocument();
  });
});

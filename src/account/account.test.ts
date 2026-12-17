import { resetApp } from '../components/common/testing/resetApp';
import { installFakeSources } from '../data/testing';
import type { FakeSources } from '../data/testing';
import { useChartStore, useUiStore, useWatchlistStore } from '../store';
import { changePassword, confirmEmail, deleteAccount, loadAccount, logIn, logOut, resetPassword, saveProfile, sendConfirmationLink, sendResetLink, signUp, useAccountStore } from './accountStore';
import { MY_MARKETS_LIST, applyMarkets, currentPreferences, marketSymbols } from './apply';
import { DEFAULT_PREFERENCES, samePreferences, sanitizePreferences } from './preferences';
import type { Preferences } from './preferences';
import { startAccount } from './sync';
import { installFakeAccounts } from './testing';
import type { FakeAccounts } from './testing';

const ROBIN = { name: 'Robin', email: 'robin@example.com', password: 'correct horse battery' };
const PREFS: Preferences = { theme: 'light', palette: 'cb', markets: ['crypto', 'perps'], chart: { symbol: 'BTC-PERP', interval: '15m', chartType: 'line' } };

let accounts: FakeAccounts;
let sources: FakeSources;

beforeEach(() => {
  resetApp();
  sources = installFakeSources();
  accounts = installFakeAccounts();
});

afterEach(() => {
  accounts.uninstall();
  sources.uninstall();
  vi.useRealTimers();
});

const account = () => useAccountStore.getState();
const myMarkets = () => useWatchlistStore.getState().lists.find((list) => list.name === MY_MARKETS_LIST);

describe('sanitizePreferences', () => {
  it('keeps what this version knows and falls back field by field', () => {
    expect(sanitizePreferences(PREFS)).toEqual(PREFS);
    expect(sanitizePreferences({ theme: 'neon', palette: 'cb', markets: ['perps', 'bonds', 'crypto', 'crypto'], chart: { symbol: ' btcusdt ', interval: '2h', chartType: 'line' } })).toEqual({
      theme: 'dark',
      palette: 'cb',
      markets: ['crypto', 'perps'],
      chart: { symbol: 'BTCUSDT', interval: '1D', chartType: 'line' },
    });
    expect(sanitizePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(sanitizePreferences({ chart: { symbol: 'not a ticker!' } }).chart.symbol).toBe(DEFAULT_PREFERENCES.chart.symbol);
    expect(samePreferences(PREFS, { ...PREFS, markets: ['crypto'] })).toBe(false);
    expect(samePreferences(PREFS, structuredClone(PREFS))).toBe(true);
  });
});

describe('the account in a browser', () => {
  it('starts as a visitor when nobody is signed in', async () => {
    expect(account().status).toBe('checking');
    await loadAccount();
    expect(account()).toMatchObject({ status: 'guest', user: null, available: true });
  });

  it('signs up from this browser’s look and chart, and leaves the workspace alone', async () => {
    useUiStore.getState().setTheme('light');
    useChartStore.getState().setSymbol('ETHUSDT');
    const lists = useWatchlistStore.getState().lists;

    const result = await signUp(ROBIN);
    expect(result.ok).toBe(true);
    expect(account().status).toBe('signedIn');
    expect(account().user).toMatchObject({ name: 'Robin', email: 'robin@example.com' });
    expect(account().user?.preferences).toEqual({ ...currentPreferences(), markets: [] });
    expect(account().user?.preferences.chart.symbol).toBe('ETHUSDT');
    expect(useWatchlistStore.getState().lists).toBe(lists);
    expect(accounts.hasSession()).toBe(true);
  });

  it('reports why a sign-up failed, with its field', async () => {
    await signUp(ROBIN);
    await logOut();
    const taken = await signUp({ ...ROBIN, name: 'Someone' });
    expect(taken).toMatchObject({ ok: false, code: 'email-taken', field: 'email' });
    expect(account().status).toBe('guest');

    accounts.setOffline(true);
    expect(await signUp({ ...ROBIN, email: 'other@example.com' })).toMatchObject({ ok: false, code: 'network' });
  });

  it('applies saved preferences in full: look, chart and the "My markets" list', async () => {
    await signUp(ROBIN);
    const result = await saveProfile({ preferences: PREFS }, { apply: true });
    expect(result.ok).toBe(true);
    expect(useUiStore.getState()).toMatchObject({ theme: 'light', palette: 'cb' });
    expect(useChartStore.getState()).toMatchObject({ symbol: 'BTC-PERP', interval: '15m', chartType: 'line' });
    const list = myMarkets();
    expect(list?.symbols).toEqual(marketSymbols(['crypto', 'perps']));
    expect(list?.symbols.slice(0, 2)).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(list?.symbols).toContain('BTC-PERP');
    expect(useWatchlistStore.getState().activeListId).toBe(list?.id);
  });

  it('applies everything the first time an account is used in a browser, and only the look after that', async () => {
    await signUp(ROBIN);
    await saveProfile({ preferences: PREFS }, { apply: true });
    await logOut();
    expect(account().status).toBe('guest');
    expect(accounts.hasSession()).toBe(false);

    // Another browser: nothing of this account in it yet.
    resetApp();
    expect(useChartStore.getState().symbol).toBe('BTCUSDT');
    expect((await logIn('robin@example.com', ROBIN.password)).ok).toBe(true);
    expect(useChartStore.getState()).toMatchObject({ symbol: 'BTC-PERP', interval: '15m', chartType: 'line' });
    expect(useUiStore.getState().theme).toBe('light');
    expect(myMarkets()).toBeDefined();

    // Back another day in the same browser: the chart someone moved to is left alone.
    useChartStore.getState().setSymbol('SOLUSDT');
    useUiStore.getState().setTheme('dark');
    await loadAccount();
    expect(useChartStore.getState().symbol).toBe('SOLUSDT');
    expect(useUiStore.getState().theme).toBe('light');
  });

  it('refills an existing "My markets" list and leaves the other lists alone', async () => {
    const before = useWatchlistStore.getState().lists.map((list) => list.name);
    applyMarkets({ ...PREFS, markets: ['perps'] });
    applyMarkets({ ...PREFS, markets: ['crypto', 'perps'] });
    const names = useWatchlistStore.getState().lists.map((list) => list.name);
    expect(names).toEqual([...before, MY_MARKETS_LIST]);
    expect(myMarkets()?.symbols).toEqual(marketSymbols(['perps', 'crypto']));
    // No market chosen: the list stays as it is.
    applyMarkets({ ...PREFS, markets: [] });
    expect(myMarkets()?.symbols).toEqual(marketSymbols(['perps', 'crypto']));
  });

  it('keeps the chart’s symbol when the saved one is unknown to this browser', async () => {
    await signUp(ROBIN);
    await saveProfile({ preferences: { ...PREFS, chart: { symbol: 'NEWCOIN-PERP', interval: '1h', chartType: 'area' } } }, { apply: true });
    expect(useChartStore.getState()).toMatchObject({ symbol: 'BTCUSDT', interval: '1h', chartType: 'area' });
    expect(account().user?.preferences.chart.symbol).toBe('NEWCOIN-PERP');
  });

  it('logs in with the right password only', async () => {
    await signUp(ROBIN);
    await logOut();
    expect(await logIn(ROBIN.email, 'wrong password')).toMatchObject({ ok: false, code: 'wrong-credentials' });
    expect(account().status).toBe('guest');
    expect((await logIn(ROBIN.email, ROBIN.password)).ok).toBe(true);
    expect(account().user?.name).toBe('Robin');
  });

  it('remembers who was signed in for the next visit, and forgets on logging out', async () => {
    await signUp(ROBIN);
    expect(JSON.parse(localStorage.getItem('kestrel:account') ?? '{}')).toMatchObject({ name: 'Robin' });
    await logOut();
    expect(localStorage.getItem('kestrel:account')).toBeNull();
  });

  it('becomes a visitor when the session has ended elsewhere', async () => {
    await signUp(ROBIN);
    accounts.dropSession();
    expect(await saveProfile({ name: 'Robin B' })).toMatchObject({ ok: false, code: 'signed-out' });
    expect(account()).toMatchObject({ status: 'guest', user: null });
  });

  it('changes the password and deletes the account', async () => {
    await signUp(ROBIN);
    expect(await changePassword('wrong', 'another password')).toMatchObject({ ok: false, field: 'currentPassword' });
    expect((await changePassword(ROBIN.password, 'another password')).ok).toBe(true);
    expect(account().status).toBe('signedIn');

    expect(await deleteAccount('wrong')).toMatchObject({ ok: false, field: 'password' });
    expect((await deleteAccount('another password')).ok).toBe(true);
    expect(account().status).toBe('guest');
    expect(accounts.kv.dump().filter(([key]) => !key.startsWith('rate:'))).toEqual([]);
  });

  it('resets a forgotten password with the emailed link, and signs out here', async () => {
    await loadAccount();
    expect(account().canReset).toBe(true);
    await signUp(ROBIN);

    // One email so far: the link that confirms the address, sent at sign-up.
    expect((await sendResetLink('nobody@example.com')).ok).toBe(true);
    expect(accounts.mails).toHaveLength(1);
    expect((await sendResetLink(ROBIN.email)).ok).toBe(true);
    expect(accounts.mails).toHaveLength(2);
    expect(accounts.mails[1]).toMatchObject({ to: ROBIN.email, subject: 'Reset your Kestrel password' });

    expect(await resetPassword(accounts.resetToken(), 'short')).toMatchObject({ ok: false, field: 'password' });
    expect(account().status).toBe('signedIn');
    expect((await resetPassword(accounts.resetToken(), 'a brand new password')).ok).toBe(true);
    expect(account()).toMatchObject({ status: 'guest', user: null });
    expect(accounts.hasSession()).toBe(false);
    expect(await resetPassword(accounts.resetToken(), 'yet another password')).toMatchObject({ ok: false, code: 'reset-expired' });

    expect(await logIn(ROBIN.email, ROBIN.password)).toMatchObject({ ok: false, code: 'wrong-credentials' });
    expect((await logIn(ROBIN.email, 'a brand new password')).ok).toBe(true);
  });

  it('confirms the email address with the emailed link, and can ask for a new one', async () => {
    await loadAccount();
    expect(account().canVerify).toBe(true);
    await signUp(ROBIN);
    expect(account().user?.emailVerified).toBe(false);
    const first = accounts.verifyToken();

    expect((await sendConfirmationLink()).ok).toBe(true);
    expect(accounts.mails).toHaveLength(2);
    expect(await confirmEmail(first)).toMatchObject({ ok: false, code: 'verify-expired' });
    expect(account().user?.emailVerified).toBe(false);

    expect((await confirmEmail(accounts.verifyToken())).ok).toBe(true);
    expect(account()).toMatchObject({ status: 'signedIn', user: { emailVerified: true } });
    // Asking again for a confirmed address sends nothing.
    expect(await sendConfirmationLink()).toMatchObject({ ok: true, value: { emailVerified: true } });
    expect(accounts.mails).toHaveLength(2);
  });

  it('confirms an address from a browser that is not signed in', async () => {
    await signUp(ROBIN);
    const token = accounts.verifyToken();
    await logOut();
    expect((await confirmEmail(token)).ok).toBe(true);
    expect(account().status).toBe('guest');
    expect(await logIn(ROBIN.email, ROBIN.password)).toMatchObject({ ok: true, value: { emailVerified: true } });
  });

  it('notices an address confirmed in another tab when this one is looked at again', async () => {
    const stop = startAccount();
    await loadAccount();
    await signUp(ROBIN);
    // The other tab: the same service, without this page's store hearing of it.
    await fetch('/api/account/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: accounts.verifyToken() }) });
    expect(account().user?.emailVerified).toBe(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(account().user?.emailVerified).toBe(true));
    stop();
  });

  it('knows when the site cannot send email', async () => {
    accounts.uninstall();
    accounts = installFakeAccounts({ mail: false });
    await loadAccount();
    expect(account()).toMatchObject({ available: true, canReset: false, canVerify: false });
    expect(await sendResetLink(ROBIN.email)).toMatchObject({ ok: false, code: 'reset-unavailable' });
    await signUp(ROBIN);
    expect(accounts.mails).toHaveLength(0);
    expect(await sendConfirmationLink()).toMatchObject({ ok: false, code: 'verify-unavailable' });
  });

  it('says so when the site has no account database, and when it is offline', async () => {
    accounts.uninstall();
    accounts = installFakeAccounts({ configured: false });
    await loadAccount();
    expect(account()).toMatchObject({ status: 'guest', available: false });

    accounts.uninstall();
    accounts = installFakeAccounts();
    accounts.setOffline(true);
    await loadAccount();
    expect(account()).toMatchObject({ status: 'guest', available: true });
  });
});

describe('startAccount', () => {
  it('saves a change of look to the profile, once per burst of changes', async () => {
    await signUp(ROBIN);
    vi.useFakeTimers();
    const stop = startAccount();
    await vi.advanceTimersByTimeAsync(0);
    accounts.requests.length = 0;

    useUiStore.getState().setTheme('light');
    useUiStore.getState().setTheme('system');
    useUiStore.getState().setPalette('cb');
    await vi.advanceTimersByTimeAsync(1000);
    expect(accounts.requests).toEqual(['PUT /profile']);
    expect(account().user?.preferences).toMatchObject({ theme: 'system', palette: 'cb' });

    // The saved profile coming back sets the same look again: that must not start another save.
    await vi.advanceTimersByTimeAsync(2000);
    expect(accounts.requests).toEqual(['PUT /profile']);
    stop();
  });

  it('saves nothing for a visitor', async () => {
    vi.useFakeTimers();
    const stop = startAccount();
    await vi.advanceTimersByTimeAsync(0);
    accounts.requests.length = 0;
    useUiStore.getState().setTheme('light');
    await vi.advanceTimersByTimeAsync(2000);
    expect(accounts.requests).toEqual([]);
    stop();
  });
});

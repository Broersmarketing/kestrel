import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { changePassword, deleteAccount, samePreferences, saveProfile, useAccountStore } from '../../account';
import type { AccountUser, ChartDefaults, MarketId } from '../../account';
import { navigate } from '../../app/router';
import { useUiStore } from '../../store';
import { Button, Dialog, Icon, Spinner, TextField, toast } from '../../ui';
import { PageShell, signOutAndGoHome } from '../pages/PageShell';
import { MAX_NAME_LENGTH, MIN_PASSWORD_LENGTH, failureErrors, nameError, newPasswordError } from './forms';
import type { FormErrors } from './forms';
import { ConfirmEmailNotice } from './ConfirmEmailNotice';
import { ChartPreview } from './OnboardingPage';
import { ChartFields, LookFields, MarketsField } from './PreferenceFields';
import './account.css';

const JOINED = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="k-auth__error" role="alert">
      <Icon name="warning" size={16} />
      <span>{message}</span>
    </p>
  );
}

/** The name Kestrel greets with. The email address is shown, not editable: it is the login. */
function ProfileSection({ user }: { user: AccountUser }) {
  const canVerify = useAccountStore((state) => state.canVerify);
  const [name, setName] = useState(user.name);
  const [errors, setErrors] = useState<FormErrors<'name'>>({});
  const [busy, setBusy] = useState(false);
  const changed = name.trim() !== user.name;

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy || !changed) return;
    const problem = nameError(name);
    if (problem) {
      setErrors({ name: problem });
      return;
    }
    setBusy(true);
    const result = await saveProfile({ name: name.trim() });
    setBusy(false);
    if (result.ok) {
      setErrors({});
      setName(result.value.name);
      toast({ tone: 'success', title: 'Name saved' });
    } else setErrors(failureErrors(result, ['name']));
  };

  return (
    <section className="k-account__section" aria-labelledby="account-profile">
      <div className="k-account__intro">
        <h2 id="account-profile">You</h2>
        <p>Signed up on {JOINED.format(user.createdAt)}.</p>
      </div>
      <form className="k-account__body" noValidate onSubmit={(event) => void submit(event)}>
        <FormError message={errors.form} />
        <TextField label="Name" name="name" autoComplete="name" maxLength={MAX_NAME_LENGTH} value={name} onValueChange={setName} error={errors.name} />
        <TextField
          label="Email address"
          name="email"
          value={user.email}
          readOnly
          hint={canVerify && user.emailVerified ? 'Confirmed. You log in with this address, and it cannot be changed.' : 'You log in with this address. It cannot be changed.'}
        />
        <ConfirmEmailNotice />
        <div className="k-account__actions">
          <Button type="submit" variant="primary" loading={busy} disabled={!changed}>
            Save name
          </Button>
        </div>
      </form>
    </section>
  );
}

/** Markets and the starting chart, saved together; saving puts them to work in this browser. */
function WorkspaceSection({ user }: { user: AccountUser }) {
  const [markets, setMarkets] = useState<MarketId[]>(user.preferences.markets);
  const [chart, setChart] = useState<ChartDefaults>(user.preferences.chart);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const draft = { ...user.preferences, markets, chart };
  const changed = !samePreferences(draft, user.preferences);

  const save = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    // The look is read at this moment: it may have changed on this page since the profile loaded.
    const { theme, palette } = useUiStore.getState();
    const result = await saveProfile({ preferences: { theme, palette, markets, chart } }, { apply: true });
    setBusy(false);
    if (result.ok) toast({ tone: 'success', title: 'Preferences saved', description: 'Your chart and your “My markets” watchlist follow them.' });
    else setError(result.message);
  };

  return (
    <>
      <section className="k-account__section" aria-labelledby="account-markets">
        <div className="k-account__intro">
          <h2 id="account-markets">Markets you follow</h2>
          <p>Saving refills your “My markets” watchlist with a few symbols of each market you tick.</p>
        </div>
        <div className="k-account__body k-account__body--wide">
          <MarketsField value={markets} onChange={setMarkets} />
        </div>
      </section>
      <section className="k-account__section" aria-labelledby="account-chart">
        <div className="k-account__intro">
          <h2 id="account-chart">Starting chart</h2>
          <p>What the workspace opens on in a browser you log in from. Saving also sets the chart in this one.</p>
        </div>
        <div className="k-account__body k-account__body--wide">
          <ChartFields value={chart} onChange={setChart} />
          <ChartPreview chart={chart} />
          <FormError message={error} />
          <div className="k-account__actions">
            <Button variant="primary" loading={busy} disabled={!changed} onClick={() => void save()}>
              Save markets and chart
            </Button>
            {changed ? <span className="k-account__pending">Not saved yet</span> : null}
          </div>
        </div>
      </section>
    </>
  );
}

type PasswordField = 'currentPassword' | 'newPassword';
const PASSWORD_FIELDS: readonly PasswordField[] = ['currentPassword', 'newPassword'];

function PasswordSection() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<FormErrors<PasswordField>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const found: FormErrors<PasswordField> = {};
    if (current === '') found.currentPassword = 'Enter your current password.';
    const problem = newPasswordError(next);
    if (problem) found.newPassword = problem;
    setErrors(found);
    if (found.currentPassword || found.newPassword) return;
    setBusy(true);
    const result = await changePassword(current, next);
    setBusy(false);
    if (result.ok) {
      setCurrent('');
      setNext('');
      toast({ tone: 'success', title: 'Password changed', description: 'Other browsers that were logged in to your account have been logged out.' });
    } else setErrors(failureErrors(result, PASSWORD_FIELDS));
  };

  return (
    <section className="k-account__section" aria-labelledby="account-password">
      <div className="k-account__intro">
        <h2 id="account-password">Password</h2>
        <p>Changing it logs every other browser out of your account.</p>
      </div>
      <form className="k-account__body" noValidate onSubmit={(event) => void submit(event)}>
        <FormError message={errors.form} />
        <TextField label="Current password" name="currentPassword" type="password" autoComplete="current-password" value={current} onValueChange={setCurrent} error={errors.currentPassword} />
        <TextField
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          value={next}
          onValueChange={setNext}
          error={errors.newPassword}
        />
        <div className="k-account__actions">
          <Button type="submit" loading={busy}>
            Change password
          </Button>
        </div>
      </form>
    </section>
  );
}

/** Logging out, and deleting the account after typing the password once more. */
function LeaveSection() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const close = (): void => {
    if (busy) return;
    setOpen(false);
    setPassword('');
    setError(undefined);
  };

  const confirm = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    if (password === '') {
      setError('Enter your password to delete the account.');
      return;
    }
    setBusy(true);
    const result = await deleteAccount(password);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      inputRef.current?.focus();
      return;
    }
    toast({ title: 'Your account is deleted', description: 'Nothing about it is stored any more. Your watchlists, drawings and paper trades are still in this browser.' });
    navigate('home');
  };

  return (
    <section className="k-account__section" aria-labelledby="account-leave">
      <div className="k-account__intro">
        <h2 id="account-leave">Leaving</h2>
        <p>Logging out keeps your account. Deleting it removes your name, email address and preferences from Kestrel for good.</p>
      </div>
      <div className="k-account__body">
        <div className="k-account__actions">
          <Button leadingIcon="log-out" onClick={() => void signOutAndGoHome()}>
            Log out
          </Button>
          <Button className="k-account__delete-trigger" leadingIcon="trash" aria-haspopup="dialog" onClick={() => setOpen(true)}>
            Delete account…
          </Button>
        </div>
      </div>
      <Dialog
        open={open}
        onClose={close}
        size="sm"
        title="Delete your account?"
        description="Your name, email address and preferences are removed at once and cannot be brought back. What you made in this browser (watchlists, drawings, paper trades) stays."
        initialFocusRef={inputRef}
      >
        <form className="k-account__delete" noValidate onSubmit={(event) => void confirm(event)}>
          <TextField ref={inputRef} label="Your password" name="password" type="password" autoComplete="current-password" value={password} onValueChange={setPassword} error={error} />
          <div className="k-account__actions k-account__actions--end">
            <Button onClick={close}>Keep my account</Button>
            <Button type="submit" variant="danger" loading={busy}>
              Delete account
            </Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}

/**
 * Preferences and account ('/account'): name, look, markets, starting chart, password, logging
 * out and deleting the account. Only for someone signed in: a visitor is sent to the log-in page.
 */
export function AccountPage() {
  const status = useAccountStore((state) => state.status);
  const user = useAccountStore((state) => state.user);
  useEffect(() => {
    if (status === 'guest') navigate('login', { replace: true });
  }, [status]);
  return (
    <PageShell title="Preferences and account" width="wide">
      {user ? (
        <div className="k-account">
          <h1>Preferences and account</h1>
          <ProfileSection user={user} />
          <section className="k-account__section" aria-labelledby="account-look">
            <div className="k-account__intro">
              <h2 id="account-look">Look</h2>
              <p>Saved as you choose, and the same in every browser you log in from.</p>
            </div>
            <div className="k-account__body">
              <LookFields />
            </div>
          </section>
          {/* Keyed by the account: another account's answers must not linger in the fields. */}
          <WorkspaceSection key={user.id} user={user} />
          <PasswordSection />
          <LeaveSection />
        </div>
      ) : (
        <div className="k-page__waiting">
          <Spinner label="Loading your account" />
        </div>
      )}
    </PageShell>
  );
}

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { resetPassword, useAccountStore } from '../../account';
import { navigate } from '../../app/router';
import { Button, Checkbox, Icon, TextField, toast } from '../../ui';
import { LinkButton, PageShell } from '../pages/PageShell';
import { MIN_PASSWORD_LENGTH, failureErrors, newPasswordError } from './forms';
import type { FormErrors } from './forms';
import { AccountsUnavailable } from './SignUpPage';
import './account.css';

/**
 * The token of a reset link: '/reset#token=...'. It travels after the '#', which browsers keep to
 * themselves, so it never reaches a server until the form below sends it.
 */
export function tokenFromHash(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('token');
  return token !== null && /^[\w-]{20,128}$/.test(token) ? token : null;
}

function readToken(): string | null {
  return typeof window === 'undefined' ? null : tokenFromHash(window.location.hash);
}

/** Shown when there is no usable link: none in the address, or one that expired or was used. */
function LinkGone({ used }: { used: boolean }) {
  const canReset = useAccountStore((state) => state.canReset);
  return (
    <div className="k-auth">
      <h1>{used ? 'This link no longer works' : 'Open the link from your email'}</h1>
      <p className="k-page__lede">
        {used
          ? 'A reset link works once and for one hour, and asking for a new one cancels the one before.'
          : 'This page chooses a new password, and it needs the link Kestrel emailed you to know whose. Open that link again, or ask for a new one.'}
      </p>
      {canReset ? (
        <LinkButton to="forgot" variant="primary" size="lg">
          Email me a new link
        </LinkButton>
      ) : (
        <LinkButton to="login" variant="primary" size="lg">
          Back to log in
        </LinkButton>
      )}
    </div>
  );
}

/**
 * Choosing a new password ('/reset'), reached from the emailed link. The token is taken out of
 * the address as soon as it is read, so it does not linger in the address bar or get copied
 * along with it. Saving ends every session of the account; the log-in page follows.
 */
export function ResetPasswordPage() {
  const available = useAccountStore((state) => state.available);
  const [token, setToken] = useState<string | null>(readToken);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FormErrors<'password'>>({});
  const [busy, setBusy] = useState(false);
  const [used, setUsed] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const strip = (): void => {
      if (window.location.hash !== '') window.history.replaceState(window.history.state, '', window.location.pathname);
    };
    // Another link opened in this tab while the page is showing.
    const onHashChange = (): void => {
      const next = readToken();
      if (next !== null) {
        setToken(next);
        setUsed(false);
        setErrors({});
      }
      strip();
    };
    strip();
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy || token === null) return;
    const problem = newPasswordError(password);
    if (problem) {
      setErrors({ password: problem });
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setErrors({});
    const result = await resetPassword(token, password);
    if (result.ok) {
      toast({ tone: 'success', title: 'Password changed', description: 'Log in with your new password.' });
      navigate('login', { replace: true });
      return;
    }
    setBusy(false);
    if (result.code === 'reset-expired') {
      setUsed(true);
      return;
    }
    setErrors(failureErrors(result, ['password']));
    inputRef.current?.focus();
  };

  let content;
  if (!available) content = <AccountsUnavailable />;
  else if (token === null || used) content = <LinkGone used={used} />;
  else {
    content = (
      <div className="k-auth">
        <h1>Choose a new password</h1>
        <p className="k-page__lede">It replaces the old one and logs your account out everywhere, so you log in again with the new one.</p>
        <form className="k-auth__form" noValidate onSubmit={(event) => void submit(event)}>
          {errors.form ? (
            <p className="k-auth__error" role="alert">
              <Icon name="warning" size={16} />
              <span>{errors.form}</span>
            </p>
          ) : null}
          <div className="k-auth__password">
            <TextField
              ref={inputRef}
              label="New password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
              value={password}
              onValueChange={setPassword}
              error={errors.password}
              autoFocus
            />
            <Checkbox label="Show password" checked={showPassword} onCheckedChange={setShowPassword} />
          </div>
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
            Save new password
          </Button>
        </form>
      </div>
    );
  }

  return (
    <PageShell title="Choose a new password" nav="quiet" width="narrow">
      {content}
    </PageShell>
  );
}

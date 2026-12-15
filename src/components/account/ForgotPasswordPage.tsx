import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { sendResetLink, useAccountStore } from '../../account';
import { Link } from '../../app/router';
import { Button, Icon, Spinner, TextField } from '../../ui';
import { LinkButton, PageShell } from '../pages/PageShell';
import { emailError, failureErrors } from './forms';
import type { FormErrors } from './forms';
import { AccountsUnavailable } from './SignUpPage';
import './account.css';

/** Shown on a site that has accounts but cannot send email. */
function ResetUnavailable() {
  return (
    <div className="k-auth">
      <h1>Passwords cannot be reset on this site</h1>
      <p className="k-page__lede">Kestrel cannot send email here, so it has no way to check that an address is yours. If you still know your password, you can change it under your name once you are logged in.</p>
      <LinkButton to="login" variant="primary" size="lg">
        Back to log in
      </LinkButton>
    </div>
  );
}

/**
 * "Forgot your password?" ('/forgot'): an email address in, a link to choose a new password out.
 * The page says the same thing whether or not the address has an account, as the service does.
 */
export function ForgotPasswordPage() {
  const status = useAccountStore((state) => state.status);
  const available = useAccountStore((state) => state.available);
  const canReset = useAccountStore((state) => state.canReset);
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<FormErrors<'email'>>({});
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const problem = emailError(email);
    if (problem) {
      setErrors({ email: problem });
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setErrors({});
    const address = email.trim();
    const result = await sendResetLink(address);
    setBusy(false);
    if (result.ok) {
      setSentTo(address);
      return;
    }
    setErrors(failureErrors(result, ['email']));
    inputRef.current?.focus();
  };

  let content;
  if (!available) content = <AccountsUnavailable />;
  else if (status === 'checking') {
    content = (
      <div className="k-page__waiting">
        <Spinner label="Loading" />
      </div>
    );
  } else if (!canReset) content = <ResetUnavailable />;
  else if (sentTo !== null) {
    content = (
      <div className="k-auth" role="status">
        <h1>Check your email</h1>
        <p className="k-page__lede">
          If an account uses <strong className="k-auth__address">{sentTo}</strong>, a link to choose a new password is on its way. It works once, within one hour.
        </p>
        <LinkButton to="login" variant="primary" size="lg">
          Back to log in
        </LinkButton>
        <p className="k-auth__small">
          Nothing after a few minutes? Look in your spam folder, or{' '}
          <button type="button" className="k-auth__inline" onClick={() => setSentTo(null)}>
            try again
          </button>
          .
        </p>
      </div>
    );
  } else {
    content = (
      <div className="k-auth">
        <h1>Forgot your password?</h1>
        <p className="k-page__lede">Enter the email address of your account. Kestrel emails you a link to choose a new password.</p>
        <form className="k-auth__form" noValidate onSubmit={(event) => void submit(event)}>
          {errors.form ? (
            <p className="k-auth__error" role="alert">
              <Icon name="warning" size={16} />
              <span>{errors.form}</span>
            </p>
          ) : null}
          <TextField
            ref={inputRef}
            label="Email address"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onValueChange={setEmail}
            error={errors.email}
            autoFocus
          />
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
            Email me a link
          </Button>
        </form>
        <p className="k-auth__switch">
          Remembered it? <Link to="login">Log in</Link>
        </p>
      </div>
    );
  }

  return (
    <PageShell title="Forgot your password?" nav="quiet" width="narrow">
      {content}
    </PageShell>
  );
}

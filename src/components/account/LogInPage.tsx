import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { logIn, useAccountStore } from '../../account';
import { Link, navigate } from '../../app/router';
import { Button, Checkbox, Icon, TextField } from '../../ui';
import { PageShell } from '../pages/PageShell';
import { emailError, failureErrors } from './forms';
import type { FormErrors } from './forms';
import { AccountsUnavailable } from './SignUpPage';
import './account.css';

type Field = 'email' | 'password';
const FIELDS: readonly Field[] = ['email', 'password'];

/**
 * Log-in ('/login'). On success the account's preferences are applied and the home page opens.
 * On a site that can send email it links to "Forgot your password?"; elsewhere it says a
 * forgotten password cannot be reset.
 */
export function LogInPage() {
  const status = useAccountStore((state) => state.status);
  const available = useAccountStore((state) => state.available);
  const canReset = useAccountStore((state) => state.canReset);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FormErrors<Field>>({});
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (status === 'signedIn') navigate('home', { replace: true });
  }, [status]);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const found: FormErrors<Field> = {};
    const emailProblem = emailError(email);
    if (emailProblem) found.email = emailProblem;
    if (password === '') found.password = 'Enter your password.';
    setErrors(found);
    const first = FIELDS.find((field) => found[field]);
    if (first) {
      formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setBusy(true);
    const result = await logIn(email.trim(), password);
    if (result.ok) return; // the effect above leaves the page
    setBusy(false);
    setErrors(failureErrors(result, FIELDS));
    formRef.current?.querySelector<HTMLInputElement>(`[name="${result.field ?? 'password'}"]`)?.focus();
  };

  return (
    <PageShell title="Log in" nav="quiet" width="narrow">
      {available ? (
        <div className="k-auth">
          <h1>Log in</h1>
          <p className="k-page__lede">Your look, your markets and your starting chart come with you.</p>
          <form ref={formRef} className="k-auth__form" noValidate onSubmit={(event) => void submit(event)}>
            {errors.form ? (
              <p className="k-auth__error" role="alert">
                <Icon name="warning" size={16} />
                <span>{errors.form}</span>
              </p>
            ) : null}
            <TextField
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
            <div className="k-auth__password">
              <TextField label="Password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onValueChange={setPassword} error={errors.password} />
              <div className="k-auth__beside">
                <Checkbox label="Show password" checked={showPassword} onCheckedChange={setShowPassword} />
                {canReset ? <Link to="forgot">Forgot your password?</Link> : null}
              </div>
            </div>
            <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
              Log in
            </Button>
          </form>
          <p className="k-auth__switch">
            New to Kestrel? <Link to="signup">Create an account</Link>
          </p>
          {canReset ? null : <p className="k-auth__small">Kestrel sends no email from this site, so a forgotten password cannot be reset.</p>}
        </div>
      ) : (
        <AccountsUnavailable />
      )}
    </PageShell>
  );
}

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { signUp, useAccountStore } from '../../account';
import { Link, navigate } from '../../app/router';
import { Button, Checkbox, Icon, TextField, toast } from '../../ui';
import { LinkButton, PageShell } from '../pages/PageShell';
import { MAX_NAME_LENGTH, MIN_PASSWORD_LENGTH, emailError, failureErrors, nameError, newPasswordError } from './forms';
import type { FormErrors } from './forms';
import './account.css';

type Field = 'name' | 'email' | 'password';
const FIELDS: readonly Field[] = ['name', 'email', 'password'];

/** Shown instead of a form on a site that has no account database. */
export function AccountsUnavailable() {
  return (
    <div className="k-auth">
      <h1>Accounts are not set up on this site yet</h1>
      <p className="k-page__lede">Everything else works: your watchlists, drawings and paper trades are kept in this browser.</p>
      <LinkButton to="charts" variant="primary" size="lg" trailingIcon="arrow-right">
        Open the charts
      </LinkButton>
    </div>
  );
}

/**
 * Sign-up ('/signup'): a name, an email address and a password make an account. The account
 * starts from this browser's look and chart; the questions on '/welcome' follow.
 */
export function SignUpPage() {
  const status = useAccountStore((state) => state.status);
  const available = useAccountStore((state) => state.available);
  const canReset = useAccountStore((state) => state.canReset);
  const canVerify = useAccountStore((state) => state.canVerify);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FormErrors<Field>>({});
  const [busy, setBusy] = useState(false);
  const submitted = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  // Someone who is signed in already has no use for this page. Not after this form's own
  // success: that goes on to the questions.
  useEffect(() => {
    if (status === 'signedIn' && !submitted.current) navigate('home', { replace: true });
  }, [status]);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const found: FormErrors<Field> = {};
    const nameProblem = nameError(name);
    const emailProblem = emailError(email);
    const passwordProblem = newPasswordError(password);
    if (nameProblem) found.name = nameProblem;
    if (emailProblem) found.email = emailProblem;
    if (passwordProblem) found.password = passwordProblem;
    setErrors(found);
    const first = FIELDS.find((field) => found[field]);
    if (first) {
      formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setBusy(true);
    submitted.current = true;
    const result = await signUp({ name: name.trim(), email: email.trim(), password });
    if (result.ok) {
      if (canVerify && !result.value.emailVerified) toast({ title: 'Check your email', description: 'Kestrel sent you a link to confirm your address.' });
      navigate('welcome', { replace: true });
      return;
    }
    submitted.current = false;
    setBusy(false);
    setErrors(failureErrors(result, FIELDS));
    if (result.field) formRef.current?.querySelector<HTMLInputElement>(`[name="${result.field}"]`)?.focus();
  };

  return (
    <PageShell title="Sign up" nav="quiet" width="narrow">
      {available ? (
        <div className="k-auth">
          <h1>Create your account</h1>
          <p className="k-page__lede">Then three short questions about how you want Kestrel to look and open.</p>
          <form ref={formRef} className="k-auth__form" noValidate onSubmit={(event) => void submit(event)}>
            {errors.form ? (
              <p className="k-auth__error" role="alert">
                <Icon name="warning" size={16} />
                <span>{errors.form}</span>
              </p>
            ) : null}
            <TextField
              label="Name"
              name="name"
              autoComplete="name"
              maxLength={MAX_NAME_LENGTH}
              hint="How Kestrel greets you."
              value={name}
              onValueChange={setName}
              error={errors.name}
              autoFocus
            />
            <TextField label="Email address" name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onValueChange={setEmail} error={errors.email} />
            <div className="k-auth__password">
              <TextField
                label="Password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                hint={canReset ? `At least ${MIN_PASSWORD_LENGTH} characters.` : `At least ${MIN_PASSWORD_LENGTH} characters. It cannot be reset if you forget it, so keep it somewhere safe.`}
                value={password}
                onValueChange={setPassword}
                error={errors.password}
              />
              <Checkbox label="Show password" checked={showPassword} onCheckedChange={setShowPassword} />
            </div>
            <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
              Create account
            </Button>
          </form>
          <p className="k-auth__switch">
            Already have an account? <Link to="login">Log in</Link>
          </p>
          <p className="k-auth__small">
            Kestrel stores your name, your email address and your preferences, and{' '}
            {canVerify ? 'emails you only to confirm your address and when you ask to reset your password' : canReset ? 'emails you only when you ask to reset your password' : 'never sends you email'}. The{' '}
            <Link to="privacy">privacy note</Link> has the details.
          </p>
        </div>
      ) : (
        <AccountsUnavailable />
      )}
    </PageShell>
  );
}

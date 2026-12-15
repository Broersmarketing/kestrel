import { useCallback, useEffect, useRef, useState } from 'react';
import { confirmEmail, useAccountStore } from '../../account';
import { Button, Icon, Spinner } from '../../ui';
import { LinkButton, PageShell } from '../pages/PageShell';
import { SendConfirmationButton } from './ConfirmEmailNotice';
import { tokenFromHash } from './ResetPasswordPage';
import { AccountsUnavailable } from './SignUpPage';
import './account.css';

type Phase = 'working' | 'done' | 'gone' | 'failed';

function readToken(): string | null {
  return typeof window === 'undefined' ? null : tokenFromHash(window.location.hash);
}

/** Where to go from here: the start page when signed in, the log-in page otherwise. */
function Onward() {
  const status = useAccountStore((state) => state.status);
  return status === 'signedIn' ? (
    <LinkButton to="home" variant="primary" size="lg" trailingIcon="arrow-right">
      Go to your start page
    </LinkButton>
  ) : (
    <LinkButton to="login" variant="primary" size="lg">
      Log in
    </LinkButton>
  );
}

function Confirmed() {
  return (
    <div className="k-auth" role="status">
      <h1>Your email address is confirmed</h1>
      <p className="k-page__lede">If you ever forget your password, Kestrel can send the link to choose a new one to this address.</p>
      <Onward />
    </div>
  );
}

/** Shown when there is no usable link: none in the address, or one that expired or was used. */
function LinkGone({ used }: { used: boolean }) {
  const status = useAccountStore((state) => state.status);
  const canVerify = useAccountStore((state) => state.canVerify);
  const canSend = status === 'signedIn' && canVerify;
  return (
    <div className="k-auth">
      <h1>{used ? 'This link no longer works' : 'Open the link from your email'}</h1>
      <p className="k-page__lede">
        {used
          ? 'A confirmation link works once and for 24 hours, and asking for a new one cancels the one before.'
          : 'This page confirms an email address, and it needs the link Kestrel emailed you to know which.'}{' '}
        {canSend ? 'Kestrel can email you a new one.' : 'If your address is confirmed already, there is nothing left to do. Otherwise log in and ask for a new link.'}
      </p>
      {canSend ? <SendConfirmationButton label="Email me a new link" variant="primary" size="lg" /> : <Onward />}
    </div>
  );
}

/**
 * Confirming an email address ('/verify'), reached from the emailed link. The token is taken out
 * of the address as soon as it is read and sent to the service straight away: opening the link
 * is the confirmation. It needs nobody to be signed in, since mail is often read on another
 * device than the one that signed up.
 */
export function VerifyEmailPage() {
  const available = useAccountStore((state) => state.available);
  const verified = useAccountStore((state) => state.user?.emailVerified === true);
  const [token, setToken] = useState<string | null>(readToken);
  const [phase, setPhase] = useState<Phase>(token === null ? 'gone' : 'working');
  const [problem, setProblem] = useState('');
  /** The token sent last, so that each link is sent once, also when effects run twice (StrictMode). */
  const sent = useRef<string | null>(null);

  const confirm = useCallback(async (code: string): Promise<void> => {
    setPhase('working');
    const result = await confirmEmail(code);
    if (result.ok) setPhase('done');
    else if (result.code === 'verify-expired') setPhase('gone');
    else {
      setProblem(result.message);
      setPhase('failed');
    }
  }, []);

  useEffect(() => {
    const strip = (): void => {
      if (window.location.hash !== '') window.history.replaceState(window.history.state, '', window.location.pathname);
    };
    // Another link opened in this tab while the page is showing: the page stays, the address changes.
    const onHashChange = (): void => {
      const next = readToken();
      if (next !== null) setToken(next);
      strip();
    };
    strip();
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (token === null || sent.current === token) return;
    sent.current = token;
    void confirm(token);
  }, [token, confirm]);

  let content;
  if (!available) content = <AccountsUnavailable />;
  // A link opened a second time finds its address confirmed already: that is good news, not an error.
  else if (phase === 'done' || (phase === 'gone' && verified)) content = <Confirmed />;
  else if (phase === 'working') {
    content = (
      <div className="k-page__waiting">
        <Spinner label="Confirming your email address" />
      </div>
    );
  } else if (phase === 'failed') {
    content = (
      <div className="k-auth">
        <h1>Your address is not confirmed yet</h1>
        <p className="k-auth__error" role="alert">
          <Icon name="warning" size={16} />
          <span>{problem}</span>
        </p>
        <Button variant="primary" size="lg" onClick={() => (token === null ? undefined : void confirm(token))}>
          Try again
        </Button>
      </div>
    );
  } else content = <LinkGone used={token !== null} />;

  return (
    <PageShell title="Confirm your email address" nav="quiet" width="narrow">
      {content}
    </PageShell>
  );
}

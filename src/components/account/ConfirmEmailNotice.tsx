import { useState } from 'react';
import { sendConfirmationLink, useAccountStore } from '../../account';
import { Button, Icon, cx } from '../../ui';
import type { ButtonProps } from '../../ui';
import './account.css';

/**
 * The button that emails the signed-in account a new link to confirm its address, with what came
 * of it underneath: sent, or why not.
 */
export function SendConfirmationButton({ label = 'Send the email again', variant, size }: { label?: string; variant?: ButtonProps['variant']; size?: ButtonProps['size'] }) {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; message: string } | null>(null);

  const send = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setOutcome(null);
    const result = await sendConfirmationLink();
    setBusy(false);
    if (!result.ok) setOutcome({ ok: false, message: result.message });
    // An address confirmed in the meantime needs no email: the notice around this button goes away.
    else if (!result.value.emailVerified) setOutcome({ ok: true, message: 'Sent. It can take a minute to arrive.' });
  };

  return (
    <div className="k-confirm__send">
      <Button variant={variant} size={size} loading={busy} onClick={() => void send()}>
        {label}
      </Button>
      {outcome ? (
        <p className="k-confirm__outcome" role={outcome.ok ? 'status' : 'alert'} data-tone={outcome.ok ? 'ok' : 'problem'}>
          {outcome.message}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Asks someone whose email address is not confirmed yet to open the link Kestrel emailed them.
 * Shows nothing for a confirmed address, for a visitor, and on a site that cannot send email.
 */
export function ConfirmEmailNotice({ className }: { className?: string }) {
  const user = useAccountStore((state) => state.user);
  const canVerify = useAccountStore((state) => state.canVerify);
  if (!user || user.emailVerified || !canVerify) return null;
  return (
    <aside className={cx('k-confirm', className)} aria-label="Confirm your email address">
      <Icon name="info" size={18} />
      {/* Text and button share a box, so the button lines up with the text when it wraps below it. */}
      <div className="k-confirm__main">
        <div className="k-confirm__text">
          <p className="k-confirm__title">Confirm your email address</p>
          <p>
            Kestrel emailed a link to <strong className="k-auth__address">{user.email}</strong>. Open it, so that a forgotten password can be reset through that address.
          </p>
        </div>
        <SendConfirmationButton />
      </div>
    </aside>
  );
}

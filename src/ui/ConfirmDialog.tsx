import { useRef } from 'react';
import type { ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';

/** Props for {@link ConfirmDialog}. */
export interface ConfirmDialogProps {
  /** Whether the confirmation is shown. */
  open: boolean;
  /** Short question, e.g. "Delete layout?". */
  title: ReactNode;
  /** What will happen, in plain words. */
  message?: ReactNode;
  /** Label of the confirming button; name the action ("Delete layout"). Default 'Confirm'. */
  confirmLabel?: string;
  /** Label of the dismissing button. Default 'Cancel'. */
  cancelLabel?: string;
  /** Style the confirming button as destructive. */
  danger?: boolean;
  /** Show a spinner on the confirming button and block both actions while work is in flight. */
  busy?: boolean;
  /** Called when the user confirms. The caller closes the dialog (set `open` to false). */
  onConfirm: () => void;
  /** Called on Cancel, Escape and backdrop click. */
  onCancel: () => void;
}

/**
 * A small modal asking the user to confirm an action. Focus starts on the least destructive
 * action (Cancel), so pressing Enter by reflex never confirms.
 */
export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, busy = false, onConfirm, onCancel }: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onCancel}
      title={title}
      size="sm"
      initialFocusRef={cancelRef}
      footer={
        <>
          <Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {message ? <div className="k-dialog__message">{message}</div> : null}
    </Dialog>
  );
}

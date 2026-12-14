import { useState } from 'react';
import type { FormEvent } from 'react';
import { MAX_NAME_LENGTH } from '../../store';
import type { ActionResult } from '../../store';
import { Button, Dialog, TextField, useId } from '../../ui';

/** Props for {@link NameDialog}. */
export interface NameDialogProps {
  /** Dialog heading, e.g. "New watchlist". */
  title: string;
  /** Supporting line under the heading. */
  description?: string;
  /** Text the field starts with (selected, so typing replaces it). */
  initialName?: string;
  /** Label of the confirming button, e.g. "Create list". */
  submitLabel: string;
  /** Runs the store action. A failure's message is shown under the field and the dialog stays open. */
  onSubmit: (name: string) => ActionResult;
  onClose: () => void;
}

/**
 * A small modal that asks for a watchlist name. Validation is the store's: whatever the action
 * returns (empty, too long, duplicate, limit reached) is shown inline and announced. Render it
 * only while it should be open, so every opening starts from `initialName`.
 */
export function NameDialog({ title, description, initialName = '', submitLabel, onSubmit, onClose }: NameDialogProps) {
  const formId = useId();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const result = onSubmit(name);
    if (result.ok) onClose();
    else setError(result.error);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate>
        <TextField
          label="List name"
          value={name}
          onValueChange={(value) => {
            setName(value);
            setError(null);
          }}
          onFocus={(event) => event.currentTarget.select()}
          error={error ?? undefined}
          hint={`Up to ${MAX_NAME_LENGTH} characters.`}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="done"
          data-autofocus=""
        />
      </form>
    </Dialog>
  );
}

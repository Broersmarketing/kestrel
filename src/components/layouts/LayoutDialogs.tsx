import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, RefObject } from 'react';
import { CHART_TYPE_LABELS } from '../../chart';
import { formatDateTime } from '../../lib/format';
import { MAX_NAME_LENGTH, selectActiveLayout, useChartStore, useLayoutDirty, useLayoutStore, useUiStore } from '../../store';
import type { SavedLayout } from '../../store';
import { Badge, Button, ConfirmDialog, Dialog, EmptyState, IconButton, TextField, toast, useId } from '../../ui';
import { useShellStore } from '../common/shellStore';
import { LAYOUT_CONTENTS, loadLayoutNow, openSaveLayoutAs, requestLoadLayout } from './layoutActions';
import './layouts.css';

/** A name for a new layout that is not taken yet: "BTCUSDT 1D", then "BTCUSDT 1D 2", … */
function suggestLayoutName(): string {
  const { symbol, interval } = useChartStore.getState();
  const taken = new Set(useLayoutStore.getState().layouts.map((layout) => layout.name.toLowerCase()));
  const base = `${symbol} ${interval}`;
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${base} ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return base;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function drawingCount(layout: SavedLayout): number {
  return Object.values(layout.snapshot.drawingsBySymbol).reduce((total, drawings) => total + drawings.length, 0);
}

interface SaveLayoutFormProps {
  formId: string;
  onDone: () => void;
}

function SaveLayoutForm({ formId, onDone }: SaveLayoutFormProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState(suggestLayoutName);
  const [error, setError] = useState<string | null>(null);

  // The suggestion is selected so typing replaces it.
  useEffect(() => {
    inputRef.current?.select();
  }, []);

  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const result = useLayoutStore.getState().saveLayoutAs(name);
    if (!result.ok) {
      setError(result.error);
      inputRef.current?.focus();
      return;
    }
    const saved = useLayoutStore.getState().layouts.find((layout) => layout.id === result.id);
    toast({ id: 'layout-saved', title: `Layout “${saved?.name ?? name.trim()}” saved`, tone: 'success' });
    onDone();
  };

  return (
    <form id={formId} className="k-layout-form" onSubmit={onSubmit} noValidate>
      <TextField
        ref={inputRef}
        label="Layout name"
        value={name}
        onValueChange={(value) => {
          setName(value);
          if (error) setError(null);
        }}
        error={error ?? undefined}
        hint={`Up to ${MAX_NAME_LENGTH} characters. Stores the ${LAYOUT_CONTENTS}.`}
        autoComplete="off"
        spellCheck={false}
        data-autofocus=""
      />
    </form>
  );
}

function SaveLayoutDialog() {
  const open = useShellStore((state) => state.saveAsOpen);
  const setOpen = useShellStore((state) => state.setSaveAsOpen);
  const formId = useId();
  const close = (): void => setOpen(false);
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Save layout as"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId}>
            Save layout
          </Button>
        </>
      }
    >
      <SaveLayoutForm formId={formId} onDone={close} />
    </Dialog>
  );
}

function DiscardChangesDialog() {
  const pendingId = useShellStore((state) => state.pendingLoadId);
  const setPendingId = useShellStore((state) => state.setPendingLoadId);
  const targetName = useLayoutStore((state) => state.layouts.find((layout) => layout.id === pendingId)?.name ?? null);
  const activeName = useLayoutStore((state) => selectActiveLayout(state)?.name ?? null);
  const reverting = useLayoutStore((state) => pendingId !== null && state.activeLayoutId === pendingId);

  return (
    <ConfirmDialog
      open={pendingId !== null && targetName !== null}
      title="Discard unsaved changes?"
      message={
        reverting
          ? `“${targetName}” has changes that were not saved. Loading it again restores the saved version and discards them.`
          : `“${activeName ?? 'This layout'}” has changes that were not saved. Loading “${targetName}” discards them.`
      }
      confirmLabel={reverting ? 'Discard and reload' : 'Discard and load'}
      cancelLabel="Keep editing"
      danger
      onCancel={() => setPendingId(null)}
      onConfirm={() => {
        const id = pendingId;
        setPendingId(null);
        if (id !== null) loadLayoutNow(id);
      }}
    />
  );
}

interface LayoutRowProps {
  layout: SavedLayout;
  active: boolean;
  dirty: boolean;
  renaming: boolean;
  onRename: (id: string | null) => void;
  onDelete: (id: string) => void;
  onLoad: (id: string) => void;
}

function LayoutRow({ layout, active, dirty, renaming, onRename, onDelete, onLoad }: LayoutRowProps) {
  const renameButtonRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState(layout.name);
  const [error, setError] = useState<string | null>(null);
  const wasRenaming = useRef(false);

  useEffect(() => {
    if (renaming) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (wasRenaming.current) {
      renameButtonRef.current?.focus();
    }
    wasRenaming.current = renaming;
  }, [renaming]);

  const startRename = (): void => {
    setDraft(layout.name);
    setError(null);
    onRename(layout.id);
  };

  const submitRename = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const result = useLayoutStore.getState().renameLayout(layout.id, draft);
    if (!result.ok) {
      setError(result.error);
      inputRef.current?.focus();
      return;
    }
    onRename(null);
  };

  const onRenameKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Escape') return;
    // Escape leaves rename mode instead of closing the whole dialog.
    event.preventDefault();
    event.stopPropagation();
    onRename(null);
  };

  const duplicate = (): void => {
    const result = useLayoutStore.getState().duplicateLayout(layout.id);
    if (!result.ok) {
      toast({ title: 'Layout not duplicated', description: result.error, tone: 'danger' });
      return;
    }
    const copy = useLayoutStore.getState().layouts.find((entry) => entry.id === result.id);
    toast({ title: `Duplicated as “${copy?.name ?? `${layout.name} copy`}”` });
  };

  const { snapshot } = layout;
  const indicators = snapshot.indicators.length;
  const drawings = drawingCount(layout);

  if (renaming) {
    return (
      <li className="k-layout-row k-layout-row--renaming">
        <form className="k-layout-row__rename" onSubmit={submitRename} noValidate>
          <TextField
            ref={inputRef}
            label={`New name for ${layout.name}`}
            hideLabel
            value={draft}
            onValueChange={(value) => {
              setDraft(value);
              if (error) setError(null);
            }}
            error={error ?? undefined}
            onKeyDown={onRenameKeyDown}
            autoComplete="off"
            spellCheck={false}
          />
          <div className="k-layout-row__rename-actions">
            <Button variant="primary" size="sm" type="submit">
              Rename
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onRename(null)}>
              Cancel
            </Button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="k-layout-row" data-active={active || undefined}>
      <div className="k-layout-row__main">
        <div className="k-layout-row__title">
          <span className="k-layout-row__name">{layout.name}</span>
          {active ? <Badge tone="accent">{dirty ? 'Active · edited' : 'Active'}</Badge> : null}
        </div>
        <div className="k-layout-row__meta">
          <span className="k-layout-row__symbol">{snapshot.symbol}</span>
          <span>{snapshot.interval}</span>
          <span>{CHART_TYPE_LABELS[snapshot.chartType]}</span>
          <span>{plural(indicators, 'indicator')}</span>
          <span>{plural(drawings, 'drawing')}</span>
        </div>
        <div className="k-layout-row__saved">
          Saved <time dateTime={new Date(layout.updatedAt).toISOString()}>{formatDateTime(layout.updatedAt)}</time>
        </div>
      </div>
      <div className="k-layout-row__actions">
        <Button variant="secondary" size="sm" onClick={() => onLoad(layout.id)} aria-label={`${active ? 'Reload' : 'Load'} ${layout.name}`}>
          {active ? 'Reload' : 'Load'}
        </Button>
        <IconButton ref={renameButtonRef} icon="edit" size="sm" label={`Rename ${layout.name}`} onClick={startRename} />
        <IconButton icon="copy" size="sm" label={`Duplicate ${layout.name}`} onClick={duplicate} />
        <IconButton icon="trash" size="sm" label={`Delete ${layout.name}`} onClick={() => onDelete(layout.id)} />
      </div>
    </li>
  );
}

interface ManageLayoutsBodyProps {
  onClose: () => void;
  doneRef: RefObject<HTMLButtonElement | null>;
}

function ManageLayoutsBody({ onClose, doneRef }: ManageLayoutsBodyProps) {
  const layouts = useLayoutStore((state) => state.layouts);
  const activeId = useLayoutStore((state) => state.activeLayoutId);
  const dirty = useLayoutDirty();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const refocusAfterDelete = useRef(false);
  const deleting = layouts.find((layout) => layout.id === deleteId) ?? null;

  // The row that held focus is gone after a delete: move focus to a control that still exists.
  useEffect(() => {
    if (!refocusAfterDelete.current) return;
    refocusAfterDelete.current = false;
    doneRef.current?.focus();
  }, [layouts.length, doneRef]);

  const load = (id: string): void => {
    onClose();
    requestLoadLayout(id);
  };

  const confirmDelete = (): void => {
    if (!deleting) return;
    const result = useLayoutStore.getState().deleteLayout(deleting.id);
    refocusAfterDelete.current = true;
    setDeleteId(null);
    if (result.ok) toast({ title: `Layout “${deleting.name}” deleted` });
    else toast({ title: 'Layout not deleted', description: result.error, tone: 'danger' });
  };

  return (
    <>
      {layouts.length === 0 ? (
        <EmptyState
          icon="layout"
          title="No saved layouts yet"
          description={`A layout stores the ${LAYOUT_CONTENTS}, so you can return to a chart setup in one step.`}
          action={{ label: 'Save current chart as…', icon: 'save', onClick: openSaveLayoutAs }}
        />
      ) : (
        <ul className="k-layout-list" aria-label="Saved layouts">
          {layouts.map((layout) => (
            <LayoutRow
              key={layout.id}
              layout={layout}
              active={layout.id === activeId}
              dirty={dirty}
              renaming={layout.id === renamingId}
              onRename={setRenamingId}
              onDelete={setDeleteId}
              onLoad={load}
            />
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete layout?"
        message={
          deleting
            ? `“${deleting.name}” will be removed from this device. The chart on screen does not change.`
            : undefined
        }
        confirmLabel="Delete layout"
        danger
        onCancel={() => setDeleteId(null)}
        onConfirm={confirmDelete}
      />
    </>
  );
}

function ManageLayoutsDialog() {
  const open = useUiStore((state) => state.layoutsOpen);
  const closeDialog = useUiStore((state) => state.closeDialog);
  const hasLayouts = useLayoutStore((state) => state.layouts.length > 0);
  const doneRef = useRef<HTMLButtonElement | null>(null);
  const close = (): void => closeDialog('layouts');
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Manage layouts"
      description={`A layout stores the ${LAYOUT_CONTENTS}.`}
      footer={
        <>
          {hasLayouts ? (
            <Button variant="secondary" leadingIcon="save" onClick={openSaveLayoutAs}>
              Save current chart as…
            </Button>
          ) : null}
          <Button ref={doneRef} variant={hasLayouts ? 'primary' : 'secondary'} onClick={close}>
            Done
          </Button>
        </>
      }
    >
      <ManageLayoutsBody onClose={close} doneRef={doneRef} />
    </Dialog>
  );
}

/**
 * Hosts the dialogs of the saved-layouts feature: "Save layout as", the manage-layouts list
 * (rename, duplicate, delete, load) and the confirmation shown before loading over unsaved
 * changes. Mount it once; `LayoutsMenu`, the overflow menu and the save hotkey open them.
 */
export function LayoutDialogs() {
  return (
    <>
      <ManageLayoutsDialog />
      <SaveLayoutDialog />
      <DiscardChangesDialog />
    </>
  );
}

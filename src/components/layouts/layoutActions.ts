/**
 * Saved-layout commands shared by the layouts menu, the phone overflow menu, the manage dialog and
 * the save hotkey. Each one calls the layout store and reports the outcome with a toast.
 */
import { isLayoutDirty, selectActiveLayout, useLayoutStore, useUiStore } from '../../store';
import { toast } from '../../ui';
import { useShellStore } from '../common/shellStore';

/** What a layout stores, in the words used by the empty state and the save dialog. */
export const LAYOUT_CONTENTS = 'symbol, interval, chart type, indicators and drawings';

function findName(id: string): string {
  return useLayoutStore.getState().layouts.find((layout) => layout.id === id)?.name ?? 'Layout';
}

/** Opens the "Save layout as" dialog (closing the manage dialog if it is open). */
export function openSaveLayoutAs(): void {
  useUiStore.getState().closeDialog('layouts');
  useShellStore.getState().setSaveAsOpen(true);
}

/** Saves the chart to the active layout; with no active layout it opens "Save as" instead. */
export function saveLayout(): void {
  const active = selectActiveLayout(useLayoutStore.getState());
  if (!active) {
    openSaveLayoutAs();
    return;
  }
  const result = useLayoutStore.getState().saveActiveLayout();
  if (result.ok) toast({ id: 'layout-saved', title: `Layout “${active.name}” saved`, tone: 'success' });
  else toast({ title: 'Layout not saved', description: result.error, tone: 'danger' });
}

/** Applies a saved layout to the chart, without asking. */
export function loadLayoutNow(id: string): void {
  const name = findName(id);
  const result = useLayoutStore.getState().loadLayout(id);
  if (result.ok) toast({ id: 'layout-loaded', title: `Layout “${name}” loaded` });
  else toast({ title: 'Layout not loaded', description: result.error, tone: 'danger' });
}

/**
 * Loads a saved layout. When the chart has unsaved changes against the active layout, the user is
 * asked first (the layout dialogs host shows the confirmation).
 */
export function requestLoadLayout(id: string): void {
  const { activeLayoutId } = useLayoutStore.getState();
  if (isLayoutDirty() && activeLayoutId !== null) {
    useShellStore.getState().setPendingLoadId(id);
    return;
  }
  loadLayoutNow(id);
}

/** Detaches the chart from its layout: the chart stays as it is and becomes an unsaved layout. */
export function startNewLayout(): void {
  const active = selectActiveLayout(useLayoutStore.getState());
  useLayoutStore.getState().detachLayout();
  toast({
    id: 'layout-new',
    title: 'New unsaved layout',
    description: active ? `The chart is no longer linked to “${active.name}”. Use Save as to keep it.` : 'Use Save as to keep this chart setup.',
  });
}

/** Opens the manage-layouts dialog. */
export function openManageLayouts(): void {
  useUiStore.getState().openDialog('layouts');
}

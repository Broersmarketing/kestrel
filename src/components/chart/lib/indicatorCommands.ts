/**
 * Indicator actions shared by the legends and the indicator dialogs.
 */
import { formatIndicatorLabel } from '../../../indicators';
import type { IndicatorInstance } from '../../../indicators';
import { useChartStore } from '../../../store';
import { toast } from '../../../ui';

/**
 * Removes an indicator and offers to put it back: the toast's Undo re-adds one of the same type
 * with the same parameters, colours and visibility (at the end of the list).
 */
export function removeIndicatorWithUndo(instance: IndicatorInstance): void {
  const label = formatIndicatorLabel(instance);
  useChartStore.getState().removeIndicator(instance.id);
  toast({
    id: `indicator-removed-${instance.id}`,
    title: `${label} removed`,
    action: {
      label: 'Undo',
      onClick: () => {
        const store = useChartStore.getState();
        const added = store.addIndicator(instance.type);
        if (!added.ok) {
          toast({ tone: 'danger', title: 'Could not restore the indicator', description: added.error });
          return;
        }
        store.updateIndicator(added.id, { params: instance.params, colors: instance.colors, visible: instance.visible });
      },
    },
  });
}

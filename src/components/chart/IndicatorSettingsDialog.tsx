import { useEffect, useId } from 'react';
import { PRICE_SOURCES, PRICE_SOURCE_LABELS, defaultParams, findIndicatorDef, formatIndicatorLabel } from '../../indicators';
import type { IndicatorDef, IndicatorInstance, IndicatorParamDef, IndicatorParamValue } from '../../indicators';
import { useChartStore } from '../../store';
import { Button, ColorSwatchPicker, Dialog, NumberField, Select, Switch } from '../../ui';
import { removeIndicatorWithUndo } from './lib/indicatorCommands';
import { useChartView } from './viewStore';
import './IndicatorDialogs.css';

const SOURCE_OPTIONS = PRICE_SOURCES.map((source) => ({ value: source, label: PRICE_SOURCE_LABELS[source] }));

/** Decimals implied by a parameter's step (0.1 -> 1). */
function stepDecimals(step: number | undefined): number {
  if (step === undefined || !Number.isFinite(step) || step <= 0) return 2;
  const text = String(step);
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

function rangeHint(param: IndicatorParamDef): string | undefined {
  if (param.min === undefined || param.max === undefined) return undefined;
  return `${param.min} to ${param.max}`;
}

interface ParamFieldProps {
  param: IndicatorParamDef;
  value: IndicatorParamValue | undefined;
  onChange: (value: IndicatorParamValue) => void;
}

/** One generated form control: a number field for int / float, a select for a price source. */
function ParamField({ param, value, onChange }: ParamFieldProps) {
  if (param.kind === 'source') {
    return (
      <Select
        label={param.label}
        options={SOURCE_OPTIONS}
        value={typeof value === 'string' ? value : String(param.default)}
        onValueChange={(next) => onChange(next as IndicatorParamValue)}
      />
    );
  }
  const integer = param.kind === 'int';
  return (
    <NumberField
      label={param.label}
      hint={rangeHint(param)}
      value={typeof value === 'number' ? value : null}
      min={param.min}
      max={param.max}
      step={param.step ?? (integer ? 1 : 0.1)}
      precision={integer ? 0 : stepDecimals(param.step)}
      selectOnFocus
      incrementLabel={`Increase ${param.label.toLowerCase()}`}
      decrementLabel={`Decrease ${param.label.toLowerCase()}`}
      // An emptied field keeps the last valid value until the user types a number.
      onChange={(next) => {
        if (next !== null) onChange(next);
      }}
    />
  );
}

interface SettingsFormProps {
  instance: IndicatorInstance;
  def: IndicatorDef;
}

function SettingsForm({ instance, def }: SettingsFormProps) {
  const groupId = useId();
  const update = useChartStore((state) => state.updateIndicator);

  return (
    <form className="k-ind-settings" onSubmit={(event) => event.preventDefault()} noValidate>
      {def.params.length > 0 ? (
        <fieldset className="k-ind-settings__group">
          <legend className="k-ind-settings__legend">Inputs</legend>
          <div className="k-ind-settings__grid">
            {def.params.map((param) => (
              <ParamField
                key={param.key}
                param={param}
                value={instance.params[param.key]}
                onChange={(value) => update(instance.id, { params: { [param.key]: value } })}
              />
            ))}
          </div>
        </fieldset>
      ) : (
        <p className="k-ind-settings__note">{def.name} has no inputs to adjust.</p>
      )}

      <fieldset className="k-ind-settings__group">
        <legend className="k-ind-settings__legend">{def.colorSlots.length === 1 ? 'Colour' : 'Colours'}</legend>
        {def.colorSlots.map((slot, index) => {
          const labelId = `${groupId}-color-${index}`;
          return (
            <div key={slot} className="k-ind-settings__color">
              <span id={labelId} className="k-ind-settings__color-label">
                {slot}
              </span>
              <ColorSwatchPicker
                aria-labelledby={labelId}
                value={instance.colors[index] ?? ''}
                onChange={(color) => {
                  const colors = def.colorSlots.map((_, slotIndex) => (slotIndex === index ? color : (instance.colors[slotIndex] ?? color)));
                  update(instance.id, { colors });
                }}
              />
            </div>
          );
        })}
      </fieldset>

      <Switch
        className="k-ind-settings__visible"
        label="Show on chart"
        checked={instance.visible}
        onCheckedChange={(visible) => update(instance.id, { visible })}
      />
    </form>
  );
}

/**
 * Settings of one indicator instance, generated from its definition: a field per parameter, a
 * swatch picker per colour slot and a visibility switch. Every change applies to the chart
 * immediately. "Reset to defaults" restores the parameters; "Remove" takes the indicator off the
 * chart. Open while the view store's `settingsId` names an existing instance.
 */
export function IndicatorSettingsDialog() {
  const settingsId = useChartView((state) => state.settingsId);
  const openSettings = useChartView((state) => state.openSettings);
  const instance = useChartStore((state) => (settingsId === null ? undefined : state.indicators.find((entry) => entry.id === settingsId)));
  const def = instance ? findIndicatorDef(instance.type) : undefined;
  const close = (): void => openSettings(null);
  const missing = settingsId !== null && (!instance || !def);

  // The indicator was removed elsewhere (undo, a loaded layout): forget the request.
  useEffect(() => {
    if (missing) openSettings(null);
  }, [missing, openSettings]);

  if (!instance || !def) return null;
  const label = formatIndicatorLabel(instance);

  return (
    <Dialog
      open
      onClose={close}
      size="sm"
      title={`${label} settings`}
      description={def.name === label ? undefined : def.name}
      footer={
        <>
          <Button
            variant="ghost"
            className="k-ind-settings__remove"
            leadingIcon="trash"
            onClick={() => {
              close();
              removeIndicatorWithUndo(instance);
            }}
          >
            Remove
          </Button>
          <Button onClick={() => useChartStore.getState().updateIndicator(instance.id, { params: defaultParams(instance.type) })}>
            Reset to defaults
          </Button>
          <Button variant="primary" onClick={close}>
            Done
          </Button>
        </>
      }
    >
      <SettingsForm instance={instance} def={def} />
    </Dialog>
  );
}

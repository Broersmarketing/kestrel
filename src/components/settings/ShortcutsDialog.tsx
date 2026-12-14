import { Fragment } from 'react';
import { useUiStore } from '../../store';
import { Dialog, Kbd } from '../../ui';
import { SHORTCUT_GROUPS } from './shortcuts';
import type { ShortcutEntry } from './shortcuts';
import './settings.css';

function ShortcutKeys({ entry }: { entry: ShortcutEntry }) {
  const caps = [
    ...(entry.combos ?? []).map((combo) => <Kbd key={combo} combo={combo} />),
    ...(entry.literal ?? []).map((text) => <Kbd key={text}>{text}</Kbd>),
  ];
  return (
    <>
      {caps.map((cap, index) => (
        <Fragment key={cap.key}>
          {index > 0 ? <span className="k-shortcuts__or">or</span> : null}
          {cap}
        </Fragment>
      ))}
    </>
  );
}

/**
 * Lists every keyboard shortcut in the app, grouped by area (global, chart navigation, drawing,
 * trading panel). Opens from the settings menu or with "?".
 */
export function ShortcutsDialog() {
  const open = useUiStore((state) => state.shortcutsOpen);
  const closeDialog = useUiStore((state) => state.closeDialog);
  return (
    <Dialog open={open} onClose={() => closeDialog('shortcuts')} title="Keyboard shortcuts" size="lg">
      <div className="k-shortcuts">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.id} className="k-shortcuts__group" aria-labelledby={`k-shortcuts-${group.id}`}>
            <h3 id={`k-shortcuts-${group.id}`} className="k-shortcuts__title">
              {group.title}
            </h3>
            {group.note ? <p className="k-shortcuts__note">{group.note}</p> : null}
            <dl className="k-shortcuts__list">
              {group.entries.map((entry) => (
                <div key={entry.label} className="k-shortcuts__row">
                  <dt className="k-shortcuts__label">{entry.label}</dt>
                  <dd className="k-shortcuts__keys">
                    <ShortcutKeys entry={entry} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

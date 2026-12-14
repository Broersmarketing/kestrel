/**
 * DOM scaffolding for one chart: a focusable root, two stacked canvases and a polite live region.
 * A single shared <style> element provides the focus ring; it is reference-counted per document
 * and removed with the last chart.
 */

const STYLE_ID = 'kestrel-chart-engine-style';
const ROOT_CLASS = 'kestrel-chart';
const LIVE_CLASS = 'kestrel-chart-live';

const CSS = `
.${ROOT_CLASS}{position:relative;width:100%;height:100%;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;cursor:crosshair}
.${ROOT_CLASS}:focus,.${ROOT_CLASS}:focus-visible{outline:none}
.${ROOT_CLASS}:focus-visible::after{content:"";position:absolute;inset:0;z-index:2;pointer-events:none;box-shadow:inset 0 0 0 2px var(--focus-ring, Highlight)}
.${ROOT_CLASS}>canvas{position:absolute;left:0;top:0;display:block}
.${LIVE_CLASS}{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
`;

const styleUsers = new WeakMap<Document, number>();

function retainStyle(doc: Document): void {
  const users = styleUsers.get(doc) ?? 0;
  styleUsers.set(doc, users + 1);
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  (doc.head ?? doc.documentElement).appendChild(style);
}

function releaseStyle(doc: Document): void {
  const users = (styleUsers.get(doc) ?? 1) - 1;
  if (users > 0) {
    styleUsers.set(doc, users);
    return;
  }
  styleUsers.delete(doc);
  doc.getElementById(STYLE_ID)?.remove();
}

/** The elements the engine draws on and listens to. */
export interface ChartDom {
  /** Focusable surface (role="application"); all input listeners attach here. */
  root: HTMLDivElement;
  /** Grid, series, indicators, axes, price lines, drawings. */
  base: HTMLCanvasElement;
  /** Crosshair and its axis labels, repainted without touching `base`. */
  overlay: HTMLCanvasElement;
  /** Visually hidden aria-live region for keyboard crosshair announcements. */
  live: HTMLDivElement;
  /** Remove every node created here (and the shared style when no chart is left). Idempotent. */
  destroy(): void;
}

/**
 * Build the chart's DOM inside `container`. The root carries the critical layout styles inline as
 * well, so the chart still works if the injected stylesheet is blocked.
 */
export function createChartDom(container: HTMLElement, ariaLabel: string): ChartDom {
  const doc = container.ownerDocument;
  retainStyle(doc);

  const root = doc.createElement('div');
  root.className = ROOT_CLASS;
  root.tabIndex = 0;
  root.setAttribute('role', 'application');
  root.setAttribute('aria-roledescription', 'price chart');
  root.setAttribute('aria-label', ariaLabel);
  const s = root.style;
  s.position = 'relative';
  s.width = '100%';
  s.height = '100%';
  s.overflow = 'hidden';
  s.touchAction = 'none';
  s.userSelect = 'none';
  s.cursor = 'crosshair';

  const makeCanvas = (): HTMLCanvasElement => {
    const canvas = doc.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.position = 'absolute';
    canvas.style.left = '0';
    canvas.style.top = '0';
    canvas.style.display = 'block';
    return canvas;
  };
  const base = makeCanvas();
  const overlay = makeCanvas();
  overlay.style.pointerEvents = 'none';

  const live = doc.createElement('div');
  live.className = LIVE_CLASS;
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  const ls = live.style;
  ls.position = 'absolute';
  ls.width = '1px';
  ls.height = '1px';
  ls.overflow = 'hidden';
  ls.clip = 'rect(0 0 0 0)';
  ls.whiteSpace = 'nowrap';

  root.append(base, overlay, live);
  container.appendChild(root);

  let destroyed = false;
  return {
    root,
    base,
    overlay,
    live,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      root.remove();
      releaseStyle(doc);
    },
  };
}

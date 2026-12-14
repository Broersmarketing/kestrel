import type { ChartKey, KeyActions } from './keyboard';
import { KEY_ZOOM_FACTOR, handleChartKey } from './keyboard';

interface Recorder extends KeyActions {
  calls: string[];
  data: boolean;
  wantsKeys: boolean;
  armed: boolean;
  layerUses: Set<string>;
  crosshair: boolean;
}

function recorder(): Recorder {
  const r: Recorder = {
    calls: [],
    data: true,
    wantsKeys: false,
    armed: false,
    layerUses: new Set(),
    crosshair: false,
    hasData: () => r.data,
    drawingWantsKeys: () => r.wantsKeys,
    toolArmed: () => r.armed,
    drawingKey: (key) => {
      r.calls.push(`layer:${key.key}${key.shiftKey ? '+shift' : ''}`);
      return r.layerUses.has(key.key);
    },
    moveCrosshairBars: (delta) => r.calls.push(`bars:${delta}`),
    moveCrosshairPrice: (direction, big) => r.calls.push(`price:${direction}:${big}`),
    zoom: (factor) => r.calls.push(`zoom:${factor > 1 ? 'in' : 'out'}`),
    jumpTo: (end) => r.calls.push(`jump:${end}`),
    activate: (shiftKey) => r.calls.push(`activate:${shiftKey}`),
    hideCrosshair: () => {
      r.calls.push('hide');
      return r.crosshair;
    },
    resetView: () => r.calls.push('reset'),
  };
  return r;
}

function key(k: string, mods: Partial<ChartKey> = {}): ChartKey {
  return { key: k, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...mods };
}

describe('handleChartKey', () => {
  it('maps navigation, zoom, jump, activate and reset keys', () => {
    const r = recorder();
    const used = ['ArrowLeft', 'ArrowRight', '+', '=', '-', '_', 'Home', 'End', 'Enter', ' ', '0', 'r', 'R'].map((k) =>
      handleChartKey(key(k), r),
    );
    expect(used.every(Boolean)).toBe(true);
    expect(r.calls).toEqual([
      'bars:-1',
      'bars:1',
      'zoom:in',
      'zoom:in',
      'zoom:out',
      'zoom:out',
      'jump:oldest',
      'jump:newest',
      'activate:false',
      'activate:false',
      'reset',
      'reset',
      'reset',
    ]);
    expect(KEY_ZOOM_FACTOR).toBeGreaterThan(1);
  });

  it('Shift moves ten bars and is passed to activate', () => {
    const r = recorder();
    handleChartKey(key('ArrowLeft', { shiftKey: true }), r);
    handleChartKey(key('ArrowRight', { shiftKey: true }), r);
    handleChartKey(key('Enter', { shiftKey: true }), r);
    expect(r.calls).toEqual(['bars:-10', 'bars:10', 'activate:true']);
  });

  it('never handles Tab, modified keys or unknown keys', () => {
    const r = recorder();
    r.wantsKeys = true;
    r.layerUses = new Set(['ArrowLeft', 'Delete']);
    expect(handleChartKey(key('Tab'), r)).toBe(false);
    expect(handleChartKey(key('Tab', { shiftKey: true }), r)).toBe(false);
    expect(handleChartKey(key('r', { ctrlKey: true }), r)).toBe(false);
    expect(handleChartKey(key('0', { metaKey: true }), r)).toBe(false);
    expect(handleChartKey(key('ArrowLeft', { altKey: true }), r)).toBe(false);
    expect(handleChartKey(key('Delete', { metaKey: true }), r)).toBe(false);
    expect(handleChartKey(key('x'), r)).toBe(false);
    expect(handleChartKey(key('PageUp'), r)).toBe(false);
    expect(r.calls).toEqual([]);
  });

  it('moves the price only while a tool is armed', () => {
    const r = recorder();
    expect(handleChartKey(key('ArrowUp'), r)).toBe(false);
    expect(handleChartKey(key('ArrowDown'), r)).toBe(false);
    r.armed = true;
    expect(handleChartKey(key('ArrowUp'), r)).toBe(true);
    expect(handleChartKey(key('ArrowDown', { shiftKey: true }), r)).toBe(true);
    expect(r.calls).toEqual(['price:1:false', 'price:-1:true']);
  });

  it('offers drawing keys to the layer first, and only when it wants them', () => {
    const r = recorder();
    handleChartKey(key('ArrowLeft'), r);
    handleChartKey(key('Delete'), r);
    expect(r.calls).toEqual(['bars:-1']);

    r.calls.length = 0;
    r.wantsKeys = true;
    r.layerUses = new Set(['ArrowLeft', 'Delete', 'Escape']);
    expect(handleChartKey(key('ArrowLeft', { shiftKey: true }), r)).toBe(true);
    expect(handleChartKey(key('Delete'), r)).toBe(true);
    expect(handleChartKey(key('Escape'), r)).toBe(true);
    expect(r.calls).toEqual(['layer:ArrowLeft+shift', 'layer:Delete', 'layer:Escape']);

    // Declined keys fall through to the chart; non-drawing keys never reach the layer.
    r.calls.length = 0;
    r.layerUses = new Set();
    expect(handleChartKey(key('ArrowRight'), r)).toBe(true);
    expect(handleChartKey(key('Backspace'), r)).toBe(false);
    expect(handleChartKey(key('+'), r)).toBe(true);
    expect(r.calls).toEqual(['layer:ArrowRight', 'bars:1', 'layer:Backspace', 'zoom:in']);
  });

  it('Escape hides the keyboard crosshair and is otherwise left to the page', () => {
    const r = recorder();
    expect(handleChartKey(key('Escape'), r)).toBe(false);
    r.crosshair = true;
    expect(handleChartKey(key('Escape'), r)).toBe(true);
    expect(r.calls).toEqual(['hide', 'hide']);
  });

  it('leaves navigation keys alone without data', () => {
    const r = recorder();
    r.data = false;
    for (const k of ['ArrowLeft', 'Home', 'End', '+', '-', 'Enter', ' ', '0', 'r']) {
      expect(handleChartKey(key(k), r)).toBe(false);
    }
    expect(r.calls).toEqual([]);
  });
});

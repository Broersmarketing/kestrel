/**
 * Chart screenshots: the chart's canvases composed into one PNG under a header that says what is
 * shown (symbol, interval, the newest bar's values, comparison symbols, the data source and when
 * the picture was taken). The HTML legend is not part of the canvases, so the header carries it.
 */
import { getDataSource, getSymbol } from '../../../data';
import { formatCompact, formatDateTime, formatPercent, formatPrice } from '../../../lib/format';
import { useChartStore } from '../../../store';
import { toast } from '../../../ui';
import { getActiveChartHost, getActiveChartView } from '../activeChart';
import { barsLabel, dataFreshnessPhrase } from './labels';

/** Header height in CSS px. */
const HEADER = 46;

function canvasesOf(host: HTMLElement): HTMLCanvasElement[] {
  return Array.from(host.querySelectorAll('canvas')).filter((canvas) => canvas.width > 0 && canvas.height > 0);
}

/** File name for a screenshot taken now, e.g. "BTCUSDT_1D_2026-12-14_0942.png". */
export function snapshotFileName(symbol: string, interval: string, at: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}_${pad(at.getHours())}${pad(at.getMinutes())}`;
  return `${symbol.replace(/[^A-Za-z0-9._-]+/g, '-')}_${interval}_${stamp}.png`;
}

/** Composes the active chart into one canvas, or returns null when no chart is ready. */
export function composeSnapshot(): HTMLCanvasElement | null {
  const view = getActiveChartView()?.getState();
  const host = getActiveChartHost();
  if (!view || !host || !view.theme || view.status !== 'ready') return null;
  const layers = canvasesOf(host);
  if (layers.length === 0) return null;

  const base = layers[0];
  const cssWidth = base.getBoundingClientRect().width || base.width;
  const ratio = cssWidth > 0 ? base.width / cssWidth : 1;
  const header = Math.round(HEADER * ratio);
  const out = document.createElement('canvas');
  out.width = base.width;
  out.height = base.height + header;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  const theme = view.theme;
  const { symbol, interval } = useChartStore.getState();
  const info = getSymbol(symbol);
  const precision = info?.pricePrecision ?? 2;

  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.save();
  ctx.scale(ratio, ratio);
  const width = out.width / ratio;
  const pad = 12;

  // Line 1: what is charted, and where the prices come from.
  ctx.textBaseline = 'middle';
  ctx.font = `600 14px ${theme.fontFamily}`;
  ctx.fillStyle = theme.text;
  const title = `${symbol}${info ? ` · ${info.name}` : ''} · ${barsLabel(interval)}`;
  ctx.fillText(title, pad, 15, width * 0.6);
  ctx.font = `11px ${theme.fontFamily}`;
  ctx.fillStyle = theme.textMuted;
  ctx.textAlign = 'right';
  const source = `${getDataSource(symbol).name}, ${dataFreshnessPhrase(symbol)} · ${formatDateTime(Date.now())} · Kestrel`;
  ctx.fillText(source, width - pad, 15, width * 0.38);
  ctx.textAlign = 'left';

  // Line 2: the newest bar, then the comparison symbols in their line colours.
  const candles = view.candles;
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  let x = pad;
  ctx.font = `12px ${theme.monoFontFamily}`;
  if (last) {
    const change = prev ? ((last.close - prev.close) / prev.close) * 100 : null;
    const values = `O ${formatPrice(last.open, precision)}  H ${formatPrice(last.high, precision)}  L ${formatPrice(last.low, precision)}  C ${formatPrice(last.close, precision)}`;
    ctx.fillStyle = theme.textMuted;
    ctx.fillText(values, x, 34);
    x += ctx.measureText(values).width + 10;
    if (change !== null && Number.isFinite(change)) {
      ctx.fillStyle = change >= 0 ? theme.up : theme.down;
      const text = formatPercent(change);
      ctx.fillText(text, x, 34);
      x += ctx.measureText(text).width + 10;
    }
    ctx.fillStyle = theme.textMuted;
    const volume = `Vol ${formatCompact(last.volume)}`;
    ctx.fillText(volume, x, 34);
    x += ctx.measureText(volume).width + 16;
  }
  for (const compare of view.compares) {
    if (x > width - 80) break;
    ctx.fillStyle = compare.color;
    ctx.fillRect(x, 30, 10, 2);
    ctx.fillText(compare.symbol, x + 14, 34);
    x += ctx.measureText(compare.symbol).width + 28;
  }
  ctx.restore();

  for (const layer of layers) ctx.drawImage(layer, 0, header);
  return out;
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be encoded.'))), 'image/png');
  });
}

function notReady(): void {
  toast({ id: 'snapshot', tone: 'warn', title: 'No chart to capture', description: 'Wait for the chart to load, then try again.' });
}

/** Saves a PNG of the chart to the downloads folder. */
export async function downloadSnapshot(): Promise<void> {
  const canvas = composeSnapshot();
  if (!canvas) return notReady();
  try {
    const blob = await toBlob(canvas);
    const url = URL.createObjectURL(blob);
    const { symbol, interval } = useChartStore.getState();
    const link = document.createElement('a');
    link.href = url;
    link.download = snapshotFileName(symbol, interval);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast({ id: 'snapshot', tone: 'success', title: 'Chart image saved', description: link.download });
  } catch {
    toast({ id: 'snapshot', tone: 'danger', title: 'Chart image not saved', description: 'The browser could not create the image.' });
  }
}

/** Copies a PNG of the chart to the clipboard. */
export async function copySnapshot(): Promise<void> {
  const canvas = composeSnapshot();
  if (!canvas) return notReady();
  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (!clipboard || typeof clipboard.write !== 'function' || typeof ClipboardItem === 'undefined') {
    toast({ id: 'snapshot', tone: 'warn', title: 'Copying images is not supported here', description: 'Use “Download image” instead.' });
    return;
  }
  try {
    // The promise goes straight into the item, so Safari still counts this as part of the click.
    await clipboard.write([new ClipboardItem({ 'image/png': toBlob(canvas) })]);
    toast({ id: 'snapshot', tone: 'success', title: 'Chart image copied' });
  } catch {
    toast({ id: 'snapshot', tone: 'danger', title: 'Chart image not copied', description: 'The browser did not allow access to the clipboard.' });
  }
}

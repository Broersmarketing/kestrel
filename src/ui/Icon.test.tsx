import { render } from '@testing-library/react';
import { Icon } from './Icon';
import { ICON_NAMES, ICON_SHAPES } from './icons';

const REQUIRED = [
  'search', 'plus', 'minus', 'close', 'check', 'chevron-down', 'chevron-up', 'chevron-left', 'chevron-right', 'more', 'star',
  'star-filled', 'trash', 'edit', 'sliders', 'eye', 'eye-off', 'lock', 'unlock', 'sun', 'moon', 'contrast', 'layout', 'save', 'copy',
  'undo', 'redo', 'zoom-in', 'zoom-out', 'fit', 'jump-latest', 'cursor', 'cursor-cross', 'cursor-horizontal', 'cursor-vertical', 'cursor-dot', 'eraser', 'trendline', 'ray', 'hline', 'hray', 'vline', 'rect', 'fib', 'tool-infoLine', 'tool-extendedLine', 'tool-trendAngle', 'tool-parallelChannel', 'tool-regressionTrend', 'tool-flatTopBottom', 'tool-disjointChannel', 'tool-pitchfork', 'tool-schiffPitchfork', 'tool-modifiedSchiffPitchfork', 'tool-insidePitchfork', 'tool-fibExtension', 'tool-fibChannel', 'tool-fibTimeZone', 'tool-fibFan', 'tool-fibTimeExtension', 'tool-fibCircles', 'tool-fibSpiral', 'tool-fibArcs', 'tool-fibWedge', 'tool-pitchfan', 'tool-gannBox', 'tool-gannSquare', 'tool-gannFan', 'tool-xabcd', 'tool-cypher', 'tool-headShoulders', 'tool-abcd', 'tool-trianglePattern', 'tool-threeDrives', 'tool-elliottImpulse', 'tool-elliottCorrection', 'tool-elliottTriangle', 'tool-elliottDoubleCombo', 'tool-elliottTripleCombo', 'tool-cyclicLines', 'tool-timeCycles', 'tool-sineLine', 'tool-longPosition', 'tool-shortPosition', 'tool-forecast', 'tool-anchoredVwap', 'tool-priceRange', 'tool-dateRange', 'tool-dateAndPriceRange', 'tool-brush', 'tool-highlighter', 'tool-arrow', 'tool-arrowMarkUp', 'tool-arrowMarkDown', 'tool-rotatedRect', 'tool-path', 'tool-polyline', 'tool-circle', 'tool-ellipse', 'tool-triangle', 'tool-arc', 'tool-curve', 'tool-doubleCurve', 'tool-text', 'tool-note', 'tool-callout', 'tool-comment', 'tool-priceLabel', 'tool-priceNote', 'tool-signpost', 'tool-flag', 'tool-emoji', 'magnet',
  'chart-candles', 'chart-hollow', 'chart-bars', 'chart-line', 'chart-area', 'indicator', 'list', 'info', 'trade', 'chart', 'grip',
  'arrow-up', 'arrow-down', 'keyboard', 'warning', 'flask', 'refresh', 'menu', 'panel-right', 'panel-bottom', 'clock', 'wallet', 'bell',
  'external', 'compare', 'replay', 'play', 'pause', 'step-forward', 'bolt', 'gear', 'fullscreen', 'fullscreen-exit', 'camera', 'download',
  'tool-crossLine', 'tool-gannSquareFixed', 'tool-barsPattern', 'tool-ghostFeed', 'tool-sector', 'tool-fixedRangeVolumeProfile',
  'tool-anchoredVolumeProfile', 'tool-arrowMarker', 'tool-pin', 'tool-table', 'tool-image', 'tool-post', 'tool-idea', 'tool-measure',
  'tool-zoomArea', 'pencil-lock',
  'templates', 'pencil', 'text-t', 'hex-settings', 'alarm-plus', 'layers', 'clone',
  'user', 'home', 'arrow-right', 'log-out',
];

describe('Icon', () => {
  it('offers every required name exactly once', () => {
    expect([...ICON_NAMES].sort()).toEqual([...REQUIRED].sort());
    expect(new Set(ICON_NAMES).size).toBe(ICON_NAMES.length);
    expect(Object.keys(ICON_SHAPES).sort()).toEqual([...ICON_NAMES].sort());
  });

  it.each(ICON_NAMES)('draws "%s" as a decorative 24x24 stroke icon', (name) => {
    const { container } = render(<Icon name={name} />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute('viewBox', '0 0 24 24');
    expect(svg).toHaveAttribute('stroke', 'currentColor');
    expect(svg).toHaveAttribute('stroke-width', '1.6');
    expect(svg).toHaveAttribute('stroke-linecap', 'round');
    expect(svg).toHaveAttribute('stroke-linejoin', 'round');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '16');
    expect(svg?.querySelectorAll('path, circle, rect, ellipse').length).toBeGreaterThan(0);
  });

  it('gives every icon a distinct drawing', () => {
    const drawings = ICON_NAMES.map((name) => render(<Icon name={name} />).container.innerHTML.replace(/data-icon="[^"]*"/, ''));
    expect(new Set(drawings).size).toBe(ICON_NAMES.length);
  });

  it('accepts a size, a class and an accessible label', () => {
    const { container } = render(<Icon name="warning" size={24} className="extra" label="Warning" />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('width', '24');
    expect(svg).toHaveAttribute('height', '24');
    expect(svg).toHaveClass('k-icon', 'extra');
    expect(svg).toHaveAttribute('role', 'img');
    expect(svg).toHaveAttribute('aria-label', 'Warning');
    expect(svg).not.toHaveAttribute('aria-hidden');
  });
});

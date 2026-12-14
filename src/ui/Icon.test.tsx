import { render } from '@testing-library/react';
import { Icon } from './Icon';
import { ICON_NAMES, ICON_SHAPES } from './icons';

const REQUIRED = [
  'search', 'plus', 'minus', 'close', 'check', 'chevron-down', 'chevron-up', 'chevron-left', 'chevron-right', 'more', 'star',
  'star-filled', 'trash', 'edit', 'sliders', 'eye', 'eye-off', 'lock', 'unlock', 'sun', 'moon', 'contrast', 'layout', 'save', 'copy',
  'undo', 'redo', 'zoom-in', 'zoom-out', 'fit', 'jump-latest', 'cursor', 'trendline', 'ray', 'hline', 'vline', 'rect', 'fib', 'magnet',
  'chart-candles', 'chart-hollow', 'chart-bars', 'chart-line', 'chart-area', 'indicator', 'list', 'info', 'trade', 'chart', 'grip',
  'arrow-up', 'arrow-down', 'keyboard', 'warning', 'flask', 'refresh', 'menu', 'panel-right', 'panel-bottom', 'clock', 'wallet', 'bell',
  'external',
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
    expect(svg?.querySelectorAll('path, circle, rect').length).toBeGreaterThan(0);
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

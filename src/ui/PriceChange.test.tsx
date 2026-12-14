import { render, screen } from '@testing-library/react';
import { FlashValue } from './FlashValue';
import { PriceChange, priceDirection } from './PriceChange';

describe('PriceChange', () => {
  it('renders an up move with arrow, sign and percent', () => {
    render(<PriceChange change={1.25} percent={0.52} data-testid="change" />);
    const el = screen.getByTestId('change');
    expect(el).toHaveTextContent('▲+1.25(+0.52%)');
    expect(el).toHaveAttribute('data-direction', 'up');
    expect(el).toHaveClass('k-change--up', 'num');
    expect(el.querySelector('.k-change__arrow')).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders a down move with the typographic minus', () => {
    render(<PriceChange change={-3.4} percent={-1.18} data-testid="change" />);
    const el = screen.getByTestId('change');
    expect(el).toHaveTextContent('▼−3.40(−1.18%)');
    expect(el).toHaveAttribute('data-direction', 'down');
    expect(el).toHaveClass('k-change--down');
  });

  it('renders a flat move with a dash and no sign', () => {
    render(<PriceChange change={0} percent={0} data-testid="change" />);
    const el = screen.getByTestId('change');
    expect(el).toHaveTextContent('–0.00(0.00%)');
    expect(el).toHaveAttribute('data-direction', 'flat');
    expect(el).toHaveClass('k-change--flat');
  });

  it('treats a move that rounds to zero as flat', () => {
    render(<PriceChange change={0.004} data-testid="change" />);
    expect(screen.getByTestId('change')).toHaveAttribute('data-direction', 'flat');
    expect(screen.getByTestId('change')).toHaveTextContent('–0.00');
  });

  it('shows only the percentage or only the change when asked', () => {
    const { rerender } = render(<PriceChange percent={-2.5} data-testid="change" />);
    expect(screen.getByTestId('change')).toHaveTextContent('▼−2.50%');
    rerender(<PriceChange change={0.00042} precision={5} data-testid="change" />);
    expect(screen.getByTestId('change')).toHaveTextContent('▲+0.00042');
    expect(screen.getByTestId('change')).not.toHaveTextContent('%');
  });

  it('can hide the arrow and change size', () => {
    render(<PriceChange change={2} showArrow={false} size="lg" data-testid="change" />);
    const el = screen.getByTestId('change');
    expect(el).toHaveTextContent('+2.00');
    expect(el).not.toHaveTextContent('▲');
    expect(el).toHaveClass('k-change--lg');
  });

  it('renders an em dash when no value is known', () => {
    render(<PriceChange change={null} percent={undefined} data-testid="change" />);
    expect(screen.getByTestId('change')).toHaveTextContent('—');
    expect(screen.getByTestId('change')).toHaveAttribute('data-direction', 'flat');
  });

  it('derives direction from the displayed precision', () => {
    expect(priceDirection(0.005, 2)).toBe('up');
    expect(priceDirection(-0.005, 2)).toBe('down');
    expect(priceDirection(0.0049, 2)).toBe('flat');
    expect(priceDirection(null)).toBe('flat');
    expect(priceDirection(Number.NaN)).toBe('flat');
  });
});

describe('FlashValue', () => {
  it('does not flash on first render and flashes in the direction of each change', () => {
    const { rerender } = render(<FlashValue value="100.00" data-testid="value" />);
    const el = screen.getByTestId('value');
    expect(el).toHaveTextContent('100.00');
    expect(el).not.toHaveAttribute('data-flash');

    rerender(<FlashValue value="100.25" data-testid="value" />);
    expect(el).toHaveAttribute('data-flash', 'up');
    const firstClass = el.className;

    rerender(<FlashValue value="1,100.50" data-testid="value" />);
    expect(el).toHaveAttribute('data-flash', 'up');
    expect(el.className).not.toBe(firstClass);

    rerender(<FlashValue value="99.00" data-testid="value" />);
    expect(el).toHaveAttribute('data-flash', 'down');
  });

  it('uses the numeric prop when the text is not a plain number and can be disabled', () => {
    const { rerender } = render(<FlashValue value="$1.2K" numeric={1200} data-testid="value" />);
    rerender(<FlashValue value="$1.1K" numeric={1100} data-testid="value" />);
    expect(screen.getByTestId('value')).toHaveAttribute('data-flash', 'down');
    rerender(<FlashValue value="$1.3K" numeric={1300} disabled data-testid="value" />);
    expect(screen.getByTestId('value')).not.toHaveAttribute('data-flash');
    expect(screen.getByTestId('value').className).not.toMatch(/k-flash--/);
  });

  it('does not flash when a value appears after being unknown', () => {
    const { rerender } = render(<FlashValue value="—" data-testid="value" />);
    rerender(<FlashValue value="10.00" data-testid="value" />);
    expect(screen.getByTestId('value')).not.toHaveAttribute('data-flash');
  });
});

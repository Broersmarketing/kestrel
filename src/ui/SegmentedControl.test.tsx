import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { SegmentedControl } from './SegmentedControl';
import type { SegmentOption } from './SegmentedControl';

type Interval = '1m' | '5m' | '1h' | '1D';

const OPTIONS: SegmentOption<Interval>[] = [
  { value: '1m', label: '1m', ariaLabel: '1 minute' },
  { value: '5m', label: '5m', ariaLabel: '5 minutes' },
  { value: '1h', label: '1h', ariaLabel: '1 hour', disabled: true },
  { value: '1D', label: '1D', ariaLabel: '1 day' },
];

function Harness({ onChange, initial = '5m' }: { onChange?: (value: Interval) => void; initial?: Interval }) {
  const [value, setValue] = useState<Interval>(initial);
  return (
    <SegmentedControl
      aria-label="Interval"
      options={OPTIONS}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

describe('SegmentedControl', () => {
  it('has radiogroup semantics with one checked radio', () => {
    render(<Harness />);
    expect(screen.getByRole('radiogroup', { name: 'Interval' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radio', { name: '5 minutes' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: '1 minute' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: '1 hour' })).toBeDisabled();
  });

  it('uses a roving tabindex', () => {
    render(<Harness />);
    expect(screen.getByRole('radio', { name: '5 minutes' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: '1 minute' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('radio', { name: '1 day' })).toHaveAttribute('tabindex', '-1');
  });

  it('selects on click and does not re-emit the current value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(screen.getByRole('radio', { name: '1 day' }));
    expect(onChange).toHaveBeenCalledWith('1D');
    expect(screen.getByRole('radio', { name: '1 day' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('radio', { name: '1 day' }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('moves and selects with arrow keys, skipping disabled options and wrapping', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    screen.getByRole('radio', { name: '5 minutes' }).focus();

    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith('1D');
    expect(screen.getByRole('radio', { name: '1 day' })).toHaveFocus();
    expect(screen.getByRole('radio', { name: '1 day' })).toHaveAttribute('tabindex', '0');

    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith('1m');
    expect(screen.getByRole('radio', { name: '1 minute' })).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('1D');

    await user.keyboard('{ArrowUp}');
    expect(onChange).toHaveBeenLastCalledWith('5m');
    await user.keyboard('{ArrowDown}');
    expect(onChange).toHaveBeenLastCalledWith('1D');
  });

  it('jumps with Home and End', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    screen.getByRole('radio', { name: '5 minutes' }).focus();
    await user.keyboard('{End}');
    expect(onChange).toHaveBeenLastCalledWith('1D');
    await user.keyboard('{Home}');
    expect(onChange).toHaveBeenLastCalledWith('1m');
    expect(screen.getByRole('radio', { name: '1 minute' })).toHaveFocus();
  });

  it('makes the first enabled option tabbable when nothing is selected', () => {
    render(<SegmentedControl aria-label="Side" value="" onChange={() => {}} options={[{ value: 'buy', label: 'Buy', tone: 'up' }, { value: 'sell', label: 'Sell', tone: 'down' }]} />);
    expect(screen.getByRole('radio', { name: 'Buy' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: 'Sell' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('radio', { name: 'Buy' })).toHaveClass('k-segmented__option--up');
  });

  it('disables every option when the control is disabled', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SegmentedControl aria-label="Side" disabled value="buy" onChange={onChange} options={[{ value: 'buy', label: 'Buy' }, { value: 'sell', label: 'Sell' }]} />);
    await user.click(screen.getByRole('radio', { name: 'Sell' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-disabled', 'true');
  });

  it('makes the first enabled option tabbable when the selected option is disabled', () => {
    render(<Harness initial="1h" />);
    expect(screen.getByRole('radio', { name: '1 hour' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: '1 hour' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('radio', { name: '1 minute' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: '5 minutes' })).toHaveAttribute('tabindex', '-1');
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { NumberField } from './NumberField';
import type { NumberFieldProps } from './NumberField';

function Harness({ initial = null, onChange, ...props }: Omit<NumberFieldProps, 'value' | 'onChange'> & { initial?: number | null; onChange?: (value: number | null) => void }) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <>
      <NumberField
        label="Quantity"
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
        {...props}
      />
      <button type="button" onClick={() => setValue(42)}>
        Set 42
      </button>
    </>
  );
}

describe('NumberField', () => {
  it('is a labelled spinbutton with a decimal keypad and ARIA value state', () => {
    render(<Harness initial={5} min={1} max={100} unit="shares" hint="Whole shares only" />);
    const input = screen.getByRole('spinbutton', { name: 'Quantity' });
    expect(input).toHaveAttribute('inputmode', 'decimal');
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveAttribute('aria-valuenow', '5');
    expect(input).toHaveAttribute('aria-valuemin', '1');
    expect(input).toHaveAttribute('aria-valuemax', '100');
    expect(input).toHaveAttribute('aria-valuetext', '5 shares');
    expect(input).toHaveAccessibleDescription('Whole shares only');
  });

  it('emits parsed numbers while typing, accepting thousands separators', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const input = screen.getByRole('spinbutton');
    await user.type(input, '1,234.5');
    expect(onChange).toHaveBeenLastCalledWith(1234.5);
    expect(input).toHaveValue('1,234.5');
  });

  it('emits null when emptied', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial={7} onChange={onChange} />);
    await user.clear(screen.getByRole('spinbutton'));
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole('spinbutton')).not.toHaveAttribute('aria-valuenow');
  });

  it('rejects letters', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const input = screen.getByRole('spinbutton');
    await user.type(input, '1a2b');
    expect(input).toHaveValue('12');
    expect(onChange).toHaveBeenLastCalledWith(12);
  });

  it('clamps, rounds and formats on blur', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} min={1} max={500} precision={2} />);
    const input = screen.getByRole('spinbutton');
    await user.type(input, '1234.567');
    expect(onChange).toHaveBeenLastCalledWith(1234.567);
    await user.tab();
    expect(onChange).toHaveBeenLastCalledWith(500);
    expect(input).toHaveValue('500.00');

    await user.clear(input);
    await user.type(input, '0.004');
    await user.tab();
    expect(onChange).toHaveBeenLastCalledWith(1);
    expect(input).toHaveValue('1.00');
  });

  it('formats with grouping on blur and commits on Enter', async () => {
    const user = userEvent.setup();
    render(<Harness precision={2} grouping />);
    const input = screen.getByRole('spinbutton');
    await user.type(input, '1234567.891{Enter}');
    expect(input).toHaveValue('1,234,567.89');
  });

  it('reverts unparseable text to the last valid value on blur', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial={10} onChange={onChange} precision={0} />);
    const input = screen.getByRole('spinbutton');
    await user.clear(input);
    await user.type(input, '1.2.3');
    await user.tab();
    expect(input).toHaveValue('1');
    expect(onChange).toHaveBeenLastCalledWith(1);
  });

  it('steps with the arrow keys, x10 with Shift and Page keys', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial={10} onChange={onChange} min={0} max={100} />);
    const input = screen.getByRole('spinbutton');
    input.focus();
    await user.keyboard('{ArrowUp}');
    expect(onChange).toHaveBeenLastCalledWith(11);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(onChange).toHaveBeenLastCalledWith(9);
    await user.keyboard('{Shift>}{ArrowUp}{/Shift}');
    expect(onChange).toHaveBeenLastCalledWith(19);
    await user.keyboard('{PageUp}');
    expect(onChange).toHaveBeenLastCalledWith(29);
    await user.keyboard('{PageDown}{PageDown}{PageDown}{PageDown}');
    expect(onChange).toHaveBeenLastCalledWith(0);
    expect(input).toHaveValue('0');
  });

  it('steps decimals without floating-point drift', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial={0.1} onChange={onChange} step={0.2} precision={2} />);
    screen.getByRole('spinbutton').focus();
    await user.keyboard('{ArrowUp}');
    expect(onChange).toHaveBeenLastCalledWith(0.3);
    expect(screen.getByRole('spinbutton')).toHaveValue('0.30');
  });

  it('does not change on mouse wheel', () => {
    const onChange = vi.fn();
    render(<Harness initial={10} onChange={onChange} />);
    const input = screen.getByRole('spinbutton');
    input.focus();
    fireEvent.wheel(input, { deltaY: -120 });
    fireEvent.wheel(input, { deltaY: 120 });
    expect(onChange).not.toHaveBeenCalled();
    expect(input).toHaveValue('10');
  });

  it('follows external value changes', async () => {
    const user = userEvent.setup();
    render(<Harness initial={1} precision={2} />);
    expect(screen.getByRole('spinbutton')).toHaveValue('1.00');
    await user.click(screen.getByRole('button', { name: 'Set 42' }));
    expect(screen.getByRole('spinbutton')).toHaveValue('42.00');
  });

  it('shows errors with aria-invalid and a linked message', () => {
    render(<Harness error="Enter a quantity of at least 1." hint="ignored while invalid" />);
    const input = screen.getByRole('spinbutton');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a quantity of at least 1.');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a quantity of at least 1.');
  });

  describe('stepper buttons', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('step once on press and repeat while held', () => {
      const onChange = vi.fn();
      render(<Harness initial={1} onChange={onChange} max={50} />);
      const up = screen.getByRole('button', { name: 'Increase' });
      fireEvent.pointerDown(up, { button: 0 });
      expect(onChange).toHaveBeenLastCalledWith(2);
      act(() => {
        vi.advanceTimersByTime(399);
      });
      expect(onChange).toHaveBeenCalledTimes(1);
      act(() => {
        vi.advanceTimersByTime(1 + 60 * 3);
      });
      expect(onChange).toHaveBeenLastCalledWith(5);
      fireEvent.pointerUp(up);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(onChange).toHaveBeenLastCalledWith(5);
    });

    it('stop at the bound and disable the button there', () => {
      const onChange = vi.fn();
      render(<Harness initial={2} onChange={onChange} min={0} />);
      const down = screen.getByRole('button', { name: 'Decrease' });
      fireEvent.pointerDown(down, { button: 0 });
      act(() => {
        vi.advanceTimersByTime(400 + 60 * 10);
      });
      expect(onChange).toHaveBeenLastCalledWith(0);
      expect(onChange).toHaveBeenCalledTimes(2);
      expect(down).toBeDisabled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('ignores non-primary buttons and stops when the pointer leaves', () => {
      const onChange = vi.fn();
      render(<Harness initial={1} onChange={onChange} />);
      const up = screen.getByRole('button', { name: 'Increase' });
      fireEvent.pointerDown(up, { button: 2 });
      expect(onChange).not.toHaveBeenCalled();
      fireEvent.pointerDown(up, { button: 0 });
      fireEvent.pointerLeave(up);
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(onChange).toHaveBeenCalledTimes(1);
    });
  });

  it('does nothing when disabled or read-only', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<NumberField label="Quantity" value={3} onChange={onChange} readOnly />);
    screen.getByRole('spinbutton').focus();
    await user.keyboard('{ArrowUp}');
    expect(onChange).not.toHaveBeenCalled();
    rerender(<NumberField label="Quantity" value={3} onChange={onChange} disabled />);
    expect(screen.getByRole('spinbutton')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase' })).toBeDisabled();
  });

  it('works uncontrolled', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NumberField aria-label="Length" defaultValue={14} onChange={onChange} hideSteppers />);
    const input = screen.getByRole('spinbutton', { name: 'Length' });
    expect(input).toHaveValue('14');
    expect(screen.queryByRole('button', { name: 'Increase' })).not.toBeInTheDocument();
    input.focus();
    await user.keyboard('{ArrowUp}');
    expect(input).toHaveValue('15');
    expect(onChange).toHaveBeenLastCalledWith(15);
  });
});

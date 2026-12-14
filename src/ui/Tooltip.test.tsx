import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { Menu, MenuItem } from './Menu';
import { Tooltip } from './Tooltip';

describe('Tooltip', () => {
  it('shows immediately on keyboard focus and describes the trigger', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Fit all bars in view" shortcut="alt+r">
        <button type="button">Fit</button>
      </Tooltip>,
    );
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.tab();
    const button = screen.getByRole('button', { name: 'Fit' });
    expect(button).toHaveFocus();
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Fit all bars in view');
    expect(tooltip).toHaveTextContent('Alt');
    expect(button).toHaveAttribute('aria-describedby', tooltip.id);
    expect(button).toHaveAccessibleDescription(/Fit all bars in view/);
  });

  it('hides on blur and on Escape', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Tooltip content="Hint">
          <button type="button">One</button>
        </Tooltip>
        <button type="button">Two</button>
      </>,
    );
    await user.tab();
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'One' })).not.toHaveAttribute('aria-describedby');

    await user.tab();
    await user.tab({ shift: true });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    await user.tab();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('does not show when focus arrives through a click', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Hint" delay={10_000}>
        <button type="button">One</button>
      </Tooltip>,
    );
    await user.click(screen.getByRole('button', { name: 'One' }));
    expect(screen.getByRole('button', { name: 'One' })).toHaveFocus();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('preserves the child handlers and an existing description', async () => {
    const user = userEvent.setup();
    const onFocus = vi.fn();
    render(
      <>
        <span id="existing">Existing description</span>
        <Tooltip content="Extra hint">
          <button type="button" onFocus={onFocus} aria-describedby="existing">
            One
          </button>
        </Tooltip>
      </>,
    );
    await user.tab();
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'One' })).toHaveAccessibleDescription('Existing description Extra hint');
  });

  it('renders the child untouched without content or when disabled', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Tooltip content="">
          <button type="button">Empty</button>
        </Tooltip>
        <Tooltip content="Never" disabled>
          <button type="button">Disabled</button>
        </Tooltip>
      </>,
    );
    await user.tab();
    await user.tab();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  describe('pointer hover', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('waits about 400 ms before showing and hides on leave', () => {
      render(
        <Tooltip content="Hover hint">
          <button type="button">One</button>
        </Tooltip>,
      );
      const button = screen.getByRole('button', { name: 'One' });
      fireEvent.pointerEnter(button, { pointerType: 'mouse' });
      act(() => {
        vi.advanceTimersByTime(399);
      });
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(screen.getByRole('tooltip')).toHaveTextContent('Hover hint');
      fireEvent.pointerLeave(button, { pointerType: 'mouse' });
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('cancels a pending tooltip when the pointer leaves or presses', () => {
      render(
        <Tooltip content="Hover hint">
          <button type="button">One</button>
        </Tooltip>,
      );
      const button = screen.getByRole('button', { name: 'One' });
      fireEvent.pointerEnter(button, { pointerType: 'mouse' });
      fireEvent.pointerLeave(button, { pointerType: 'mouse' });
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

      fireEvent.pointerEnter(button, { pointerType: 'mouse' });
      fireEvent.pointerDown(button, { pointerType: 'mouse' });
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('never shows for touch input', () => {
      render(
        <Tooltip content="Hover hint">
          <button type="button">One</button>
        </Tooltip>,
      );
      fireEvent.pointerEnter(screen.getByRole('button', { name: 'One' }), { pointerType: 'touch' });
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  });
});

describe('IconButton', () => {
  it('uses its label as the accessible name and tooltip without duplicating it as a description', async () => {
    const user = userEvent.setup();
    render(<IconButton icon="undo" label="Undo" shortcut="mod+z" />);
    const button = screen.getByRole('button', { name: 'Undo' });
    expect(button).toHaveAttribute('aria-keyshortcuts', 'Control+Z');
    expect(button).not.toHaveAttribute('aria-pressed');
    await user.tab();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Undo');
    expect(button).not.toHaveAttribute('aria-describedby');
  });

  it('exposes toggle state with aria-pressed', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(<IconButton icon="magnet" label="Snap" pressed={false} onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'Snap' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<IconButton icon="magnet" label="Snap" pressed onClick={onClick} />);
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  it('passes injected props through, so a wrapped button works as a Menu trigger', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const buttonRef = { current: null as HTMLButtonElement | null };
    render(
      <Menu
        label="Chart type"
        trigger={
          <Tooltip content="Change the chart type">
            <Button ref={buttonRef} onClick={onClick}>
              Candles
            </Button>
          </Tooltip>
        }
      >
        <MenuItem>Line</MenuItem>
      </Menu>,
    );
    const trigger = screen.getByRole('button', { name: 'Candles' });
    expect(buttonRef.current).toBe(trigger);
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    // Keyboard focus shows the hint; opening the menu hides it and keeps it hidden.
    await user.tab();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Change the chart type');
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Line' })).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // The button's own click handler still runs, before the menu toggles.
    await user.click(trigger);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('menu', { name: 'Chart type' })).toBeInTheDocument();
  });

  it('forwards props even when there is no content to show', () => {
    render(
      <Tooltip content="" data-testid="plain" className="extra">
        <button type="button" className="own">
          Plain
        </button>
      </Tooltip>,
    );
    const button = screen.getByTestId('plain');
    expect(button).toHaveClass('own', 'extra');
  });
});

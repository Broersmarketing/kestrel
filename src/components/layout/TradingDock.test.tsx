import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { BOTTOM_PANEL_DEFAULT_HEIGHT, BOTTOM_PANEL_MAX_HEIGHT, BOTTOM_PANEL_MIN_HEIGHT, useUiStore } from '../../store';
import { resetApp } from '../common/testing/resetApp';
import { TradingDock } from './TradingDock';

const mounts = vi.hoisted(() => ({ panel: 0 }));

vi.mock('../trading/TradingPanel', async () => {
  const { useEffect } = await import('react');
  return {
    TradingPanel: () => {
      useEffect(() => {
        mounts.panel += 1;
      }, []);
      return <section aria-label="Paper trading" />;
    },
  };
});

function Harness({ initialOpen = true }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return <TradingDock open={open} onOpenChange={setOpen} />;
}

const handle = () => screen.getByRole('separator', { name: 'Resize paper trading panel' });
const height = () => useUiStore.getState().bottomPanelHeight;

beforeEach(() => {
  resetApp();
  mounts.panel = 0;
});

describe('TradingDock', () => {
  it('exposes the resize handle as a focusable separator with its value range', () => {
    render(<Harness />);
    expect(handle()).toHaveAttribute('tabindex', '0');
    expect(handle()).toHaveAttribute('aria-orientation', 'horizontal');
    expect(handle()).toHaveAttribute('aria-valuenow', String(BOTTOM_PANEL_DEFAULT_HEIGHT));
    expect(handle()).toHaveAttribute('aria-valuemin', String(BOTTOM_PANEL_MIN_HEIGHT));
    expect(handle()).toHaveAttribute('aria-valuemax', String(BOTTOM_PANEL_MAX_HEIGHT));
    expect(document.getElementById(handle().getAttribute('aria-controls') ?? '')).toHaveStyle({ blockSize: `${BOTTOM_PANEL_DEFAULT_HEIGHT}px` });
  });

  it('resizes with the arrow keys, Home and End and stores the height', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    handle().focus();
    await user.keyboard('{ArrowUp}');
    expect(height()).toBe(BOTTOM_PANEL_DEFAULT_HEIGHT + 24);
    expect(handle()).toHaveAttribute('aria-valuenow', String(BOTTOM_PANEL_DEFAULT_HEIGHT + 24));
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(height()).toBe(BOTTOM_PANEL_DEFAULT_HEIGHT - 24);
    await user.keyboard('{Shift>}{ArrowUp}{/Shift}');
    expect(height()).toBe(BOTTOM_PANEL_DEFAULT_HEIGHT + 72);
    await user.keyboard('{Home}');
    expect(height()).toBe(BOTTOM_PANEL_MIN_HEIGHT);
    await user.keyboard('{ArrowDown}');
    expect(height()).toBe(BOTTOM_PANEL_MIN_HEIGHT);
    await user.keyboard('{End}');
    expect(height()).toBe(BOTTOM_PANEL_MAX_HEIGHT);
  });

  it('resizes by dragging and commits the height when the pointer is released', () => {
    render(<Harness />);
    fireEvent.pointerDown(handle(), { pointerId: 1, button: 0, clientY: 500 });
    fireEvent.pointerMove(handle(), { pointerId: 1, clientY: 440 });
    // Live feedback while dragging, nothing stored yet.
    expect(handle()).toHaveAttribute('aria-valuenow', String(BOTTOM_PANEL_DEFAULT_HEIGHT + 60));
    expect(height()).toBe(BOTTOM_PANEL_DEFAULT_HEIGHT);
    fireEvent.pointerMove(handle(), { pointerId: 1, clientY: 900 });
    expect(handle()).toHaveAttribute('aria-valuenow', String(BOTTOM_PANEL_MIN_HEIGHT));
    fireEvent.pointerMove(handle(), { pointerId: 1, clientY: 400 });
    fireEvent.pointerUp(handle(), { pointerId: 1, clientY: 400 });
    expect(height()).toBe(BOTTOM_PANEL_DEFAULT_HEIGHT + 100);
  });

  it('collapses on Enter or double-click to a slim bar that expands again', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    handle().focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    const expand = screen.getByRole('button', { name: 'Expand paper trading panel' });
    expect(expand).toHaveFocus();
    expect(screen.getByText('Paper trading')).toBeInTheDocument();
    expect(screen.getByText(/Yahoo Finance · 15 s refresh prices, pretend money/)).toBeInTheDocument();
    // The panel stays mounted but hidden, so a drafted order survives.
    expect(screen.getByRole('region', { name: 'Paper trading', hidden: true })).not.toBeVisible();

    await user.keyboard('{Enter}');
    expect(handle()).toHaveFocus();
    expect(screen.getByRole('region', { name: 'Paper trading' })).toBeVisible();
    expect(mounts.panel).toBe(1);

    await user.dblClick(handle());
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    // The whole bar is a pointer target as well.
    await user.click(screen.getByText('Paper trading'));
    expect(handle()).toBeInTheDocument();
  });

  it('does not mount the panel until the dock is first opened', async () => {
    const user = userEvent.setup();
    render(<Harness initialOpen={false} />);
    expect(mounts.panel).toBe(0);
    expect(screen.queryByRole('region', { name: 'Paper trading', hidden: true })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Expand paper trading panel' }));
    expect(mounts.panel).toBe(1);
  });
});

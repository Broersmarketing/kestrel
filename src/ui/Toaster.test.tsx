import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { pushModalLayer } from './layers';
import { Toaster } from './Toaster';
import { MAX_VISIBLE_TOASTS, dismissToast, getToasts, toast } from './toastStore';

describe('toast lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    act(() => dismissToast());
    vi.useRealTimers();
  });

  it('renders nothing visible until a toast is raised, then removes it after its duration', () => {
    render(<Toaster />);
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeInTheDocument();
    expect(screen.queryByText('Layout saved')).not.toBeInTheDocument();

    act(() => {
      toast({ title: 'Layout saved', description: 'Stored in this browser.' });
    });
    const polite = screen.getByRole('status');
    expect(polite).toHaveAttribute('aria-live', 'polite');
    expect(within(polite).getByText('Layout saved')).toBeInTheDocument();
    expect(within(polite).getByText('Stored in this browser.')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(screen.getByText('Layout saved')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Layout saved')).not.toBeInTheDocument();
    expect(getToasts()).toHaveLength(0);
  });

  it('announces danger toasts assertively and keeps them longer', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: 'Order rejected', tone: 'danger' });
    });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('aria-live', 'assertive');
    expect(within(alert).getByText('Order rejected')).toBeInTheDocument();
    expect(within(alert).getByRole('img', { name: 'Error' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('Order rejected')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.queryByText('Order rejected')).not.toBeInTheDocument();
  });

  it('honours a custom duration and keeps sticky toasts', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: 'Quick', duration: 1000 });
      toast({ title: 'Sticky', duration: 0 });
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText('Quick')).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText('Sticky')).toBeInTheDocument();
  });

  it('dismisses by id, by button and all at once', () => {
    render(<Toaster />);
    let first = '';
    act(() => {
      first = toast({ title: 'First' });
      toast({ title: 'Second' });
      toast({ title: 'Third' });
    });
    act(() => dismissToast(first));
    expect(screen.queryByText('First')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss: Second' }));
    expect(screen.queryByText('Second')).not.toBeInTheDocument();
    expect(screen.getByText('Third')).toBeInTheDocument();

    act(() => dismissToast('does-not-exist'));
    expect(screen.getByText('Third')).toBeInTheDocument();
    act(() => dismissToast());
    expect(screen.queryByText('Third')).not.toBeInTheDocument();
  });

  it('shows at most four toasts and starts queued timers only when shown', () => {
    render(<Toaster />);
    act(() => {
      for (let index = 1; index <= 6; index += 1) toast({ title: `Toast ${index}`, duration: 1000 * index });
    });
    expect(screen.getAllByText(/^Toast \d$/)).toHaveLength(MAX_VISIBLE_TOASTS);
    expect(screen.queryByText('Toast 5')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText('Toast 1')).not.toBeInTheDocument();
    expect(screen.getByText('Toast 5')).toBeInTheDocument();
    // Toast 5 was queued for a second; its own 5 s only start now.
    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(screen.getByText('Toast 5')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Toast 5')).not.toBeInTheDocument();
  });

  it('pauses timers while hovered and resumes with the remaining time', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: 'Hover me', duration: 2000 });
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    const region = screen.getByRole('region', { name: 'Notifications' });
    fireEvent.pointerEnter(region, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByText('Hover me')).toBeInTheDocument();
    fireEvent.pointerLeave(region, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(screen.getByText('Hover me')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Hover me')).not.toBeInTheDocument();
  });

  it('pauses timers while focus is inside the stack', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: 'Focus me', duration: 1000 });
    });
    const dismiss = screen.getByRole('button', { name: 'Dismiss: Focus me' });
    act(() => dismiss.focus());
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('Focus me')).toBeInTheDocument();
    act(() => dismiss.blur());
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText('Focus me')).not.toBeInTheDocument();
  });

  it('runs the action and then dismisses the toast', () => {
    const onUndo = vi.fn();
    render(<Toaster />);
    act(() => {
      toast({ title: 'Drawing deleted', action: { label: 'Undo', onClick: onUndo } });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Drawing deleted')).not.toBeInTheDocument();
  });

  it('replaces a toast that reuses an id and restarts its timer', () => {
    render(<Toaster />);
    act(() => {
      toast({ id: 'save', title: 'Saving…', duration: 2000 });
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    act(() => {
      toast({ id: 'save', title: 'Saved', duration: 2000 });
    });
    expect(screen.queryByText('Saving…')).not.toBeInTheDocument();
    expect(getToasts()).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(screen.getByText('Saved')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });

  it('dismisses on a sideways swipe and snaps back on a short drag', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: 'Swipe me', duration: 0 });
    });
    const item = screen.getByText('Swipe me').closest('.k-toast') as HTMLElement;
    fireEvent.pointerDown(item, { pointerId: 1, button: 0, clientX: 100 });
    fireEvent.pointerMove(item, { pointerId: 1, clientX: 130 });
    expect(item.style.transform).toBe('translateX(30px)');
    fireEvent.pointerUp(item, { pointerId: 1, clientX: 130 });
    expect(screen.getByText('Swipe me')).toBeInTheDocument();
    expect(item.style.transform).toBe('');

    fireEvent.pointerDown(item, { pointerId: 2, button: 0, clientX: 100 });
    fireEvent.pointerMove(item, { pointerId: 2, clientX: 220 });
    fireEvent.pointerUp(item, { pointerId: 2, clientX: 220 });
    expect(screen.queryByText('Swipe me')).not.toBeInTheDocument();
  });

  it('keeps toasts and their timers when the stack moves into a modal and back', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: 'Survivor', duration: 2000 });
    });
    const item = screen.getByText('Survivor').closest('.k-toast') as HTMLElement;
    expect(item.closest('.k-toaster-host')?.parentElement).toBe(document.body);
    act(() => {
      vi.advanceTimersByTime(1500);
    });

    const modal = document.createElement('dialog');
    document.body.appendChild(modal);
    let release = (): void => {};
    act(() => {
      release = pushModalLayer(modal);
    });
    // Same DOM node, now inside the modal so it stays above it and usable.
    expect(screen.getByText('Survivor').closest('.k-toast')).toBe(item);
    expect(modal).toContainElement(item);

    act(() => release());
    expect(screen.getByText('Survivor').closest('.k-toast')).toBe(item);
    expect(item.closest('.k-toaster-host')?.parentElement).toBe(document.body);
    modal.remove();

    // The countdown carried on across both moves instead of starting again.
    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(screen.getByText('Survivor')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Survivor')).not.toBeInTheDocument();
  });

  it('removes its host element when unmounted', () => {
    const { unmount } = render(<Toaster />);
    expect(document.querySelector('.k-toaster-host')).toBeInTheDocument();
    unmount();
    expect(document.querySelector('.k-toaster-host')).not.toBeInTheDocument();
  });
});

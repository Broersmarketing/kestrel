import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useEffect, useRef, useState } from 'react';
import { useBreakpoint } from './useBreakpoint';
import { useControllableState } from './useControllableState';
import { useEvent } from './useEvent';
import { useFocusReturn } from './useFocusReturn';
import { useId } from './useId';
import { useMediaQuery } from './useMediaQuery';
import { useOnClickOutside } from './useOnClickOutside';

interface FakeMediaQueryList {
  matches: boolean;
  media: string;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

/** Replaces window.matchMedia with a controllable viewport width. */
function mockViewport(initialWidth: number): { setWidth: (width: number) => void; restore: () => void; listenerCount: () => number } {
  const original = window.matchMedia;
  let width = initialWidth;
  const listeners = new Set<() => void>();
  const evaluate = (query: string): boolean => {
    const max = /max-width:\s*(\d+)px/.exec(query);
    const min = /min-width:\s*(\d+)px/.exec(query);
    if (max) return width <= Number(max[1]);
    if (min) return width >= Number(min[1]);
    return false;
  };
  window.matchMedia = ((query: string): FakeMediaQueryList => ({
    get matches() {
      return evaluate(query);
    },
    media: query,
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  })) as unknown as typeof window.matchMedia;
  return {
    setWidth: (next) => {
      width = next;
      listeners.forEach((listener) => listener());
    },
    restore: () => {
      window.matchMedia = original;
    },
    listenerCount: () => listeners.size,
  };
}

describe('useMediaQuery and useBreakpoint', () => {
  it('tracks the viewport across the phone, tablet and desktop ranges', () => {
    const viewport = mockViewport(1400);
    const { result, unmount } = renderHook(() => useBreakpoint());
    expect(result.current).toBe('desktop');
    act(() => viewport.setWidth(1199));
    expect(result.current).toBe('tablet');
    act(() => viewport.setWidth(768));
    expect(result.current).toBe('tablet');
    act(() => viewport.setWidth(767));
    expect(result.current).toBe('phone');
    act(() => viewport.setWidth(1200));
    expect(result.current).toBe('desktop');
    unmount();
    expect(viewport.listenerCount()).toBe(0);
    viewport.restore();
  });

  it('returns the fallback where matchMedia is unavailable', () => {
    const original = window.matchMedia;
    // @ts-expect-error simulating an environment without matchMedia
    delete window.matchMedia;
    expect(renderHook(() => useMediaQuery('(max-width: 767px)')).result.current).toBe(false);
    expect(renderHook(() => useMediaQuery('(min-width: 1px)', true)).result.current).toBe(true);
    expect(renderHook(() => useBreakpoint()).result.current).toBe('desktop');
    window.matchMedia = original;
  });
});

describe('useControllableState', () => {
  it('stores state itself when uncontrolled', () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useControllableState({ defaultValue: 1, onChange }));
    act(() => result.current[1](2));
    expect(result.current[0]).toBe(2);
    act(() => result.current[1]((previous) => previous + 1));
    expect(result.current[0]).toBe(3);
    act(() => result.current[1](3));
    expect(onChange.mock.calls).toEqual([[2], [3]]);
  });

  it('defers to the parent when controlled', () => {
    const onChange = vi.fn();
    const { result, rerender } = renderHook(({ value }) => useControllableState({ value, defaultValue: 0, onChange }), { initialProps: { value: 5 } });
    act(() => result.current[1](6));
    expect(result.current[0]).toBe(5);
    expect(onChange).toHaveBeenCalledWith(6);
    rerender({ value: 6 });
    expect(result.current[0]).toBe(6);
  });

  it('keeps a stable setter', () => {
    const { result, rerender } = renderHook(() => useControllableState({ defaultValue: 'a' }));
    const first = result.current[1];
    rerender();
    expect(result.current[1]).toBe(first);
  });
});

describe('useEvent and useId', () => {
  it('returns a stable function that calls the latest callback', () => {
    const { result, rerender } = renderHook(({ factor }) => useEvent((n: number) => n * factor), { initialProps: { factor: 2 } });
    const first = result.current;
    expect(first(3)).toBe(6);
    rerender({ factor: 5 });
    expect(result.current).toBe(first);
    expect(first(3)).toBe(15);
  });

  it('passes a provided id through and otherwise generates a selector-safe one', () => {
    expect(renderHook(() => useId('given')).result.current).toBe('given');
    const generated = renderHook(() => useId()).result.current;
    expect(generated).toMatch(/^k[a-zA-Z0-9_-]+$/);
    expect(() => document.querySelector(`#${generated}`)).not.toThrow();
  });
});

describe('useOnClickOutside', () => {
  function Harness({ onOutside, enabled }: { onOutside: () => void; enabled?: boolean }) {
    const a = useRef<HTMLDivElement | null>(null);
    const b = useRef<HTMLDivElement | null>(null);
    useOnClickOutside([a, b], onOutside, enabled);
    return (
      <>
        <div ref={a}>
          <button type="button">inside a</button>
        </div>
        <div ref={b}>inside b</div>
        <button type="button">outside</button>
      </>
    );
  }

  it('fires only for presses outside every ref and stops when disabled or unmounted', () => {
    const onOutside = vi.fn();
    const { rerender, unmount } = render(<Harness onOutside={onOutside} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'inside a' }));
    fireEvent.pointerDown(screen.getByText('inside b'));
    expect(onOutside).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'outside' }));
    expect(onOutside).toHaveBeenCalledTimes(1);
    rerender(<Harness onOutside={onOutside} enabled={false} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'outside' }));
    expect(onOutside).toHaveBeenCalledTimes(1);
    rerender(<Harness onOutside={onOutside} />);
    unmount();
    fireEvent.pointerDown(document.body);
    expect(onOutside).toHaveBeenCalledTimes(1);
  });
});

describe('useFocusReturn', () => {
  function Panel() {
    const inner = useRef<HTMLButtonElement | null>(null);
    useFocusReturn(true);
    // Focus moves in from a later effect, after the hook has recorded the previous element.
    useEffect(() => {
      inner.current?.focus();
    }, []);
    return (
      <button type="button" ref={inner}>
        inner
      </button>
    );
  }
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          opener
        </button>
        {open ? <Panel /> : null}
        <button type="button" onClick={() => setOpen(false)}>
          closer
        </button>
      </>
    );
  }

  it('gives focus back to the element that had it when the scope became active', () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'opener' });
    act(() => opener.focus());
    fireEvent.click(opener);
    expect(screen.getByRole('button', { name: 'inner' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'closer' }));
    expect(screen.queryByRole('button', { name: 'inner' })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('does nothing while inactive', () => {
    function Inactive() {
      useFocusReturn(false);
      return <button type="button">idle</button>;
    }
    const { unmount } = render(<Inactive />);
    act(() => screen.getByRole('button', { name: 'idle' }).focus());
    unmount();
    expect(document.body).toHaveFocus();
  });
});

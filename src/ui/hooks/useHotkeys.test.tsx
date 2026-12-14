import { fireEvent, render, screen } from '@testing-library/react';
import { useHotkeys } from './useHotkeys';
import type { HotkeyBinding } from './useHotkeys';
import { pushModalLayer } from '../layers';

function Harness({ bindings, enabled }: { bindings: HotkeyBinding[]; enabled?: boolean }) {
  useHotkeys(bindings, { enabled });
  return (
    <div>
      <input aria-label="text" />
      <textarea aria-label="area" />
      <select aria-label="pick">
        <option>one</option>
      </select>
      <div aria-label="editable" contentEditable suppressContentEditableWarning>
        edit me
      </div>
      <input aria-label="check" type="checkbox" />
      <button type="button">button</button>
    </div>
  );
}

describe('useHotkeys', () => {
  it('fires for single keys pressed outside typing targets', () => {
    const handler = vi.fn();
    render(<Harness bindings={[{ combo: 'b', handler }]} />);
    fireEvent.keyDown(document.body, { key: 'b' });
    fireEvent.keyDown(screen.getByRole('button'), { key: 'b' });
    fireEvent.keyDown(screen.getByLabelText('check'), { key: 'b' });
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('ignores inputs, textareas, selects and contenteditable regions', () => {
    const handler = vi.fn();
    render(<Harness bindings={[{ combo: 'b', handler }]} />);
    for (const label of ['text', 'area', 'pick', 'editable']) {
      fireEvent.keyDown(screen.getByLabelText(label), { key: 'b' });
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it('lets a binding opt in to typing targets', () => {
    const handler = vi.fn();
    render(<Harness bindings={[{ combo: 'escape', handler, allowInInputs: true }]} />);
    fireEvent.keyDown(screen.getByLabelText('text'), { key: 'Escape' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('supports mod and shift combos and prevents the default action', () => {
    const search = vi.fn();
    const help = vi.fn();
    render(
      <Harness
        bindings={[
          { combo: 'mod+k', handler: search },
          { combo: 'shift+/', handler: help },
        ]}
      />,
    );
    // jsdom is not an Apple platform, so mod is Control.
    const notPrevented = fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    expect(notPrevented).toBe(false);
    expect(search).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: 'k' });
    expect(search).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: '?', code: 'Slash', shiftKey: true });
    expect(help).toHaveBeenCalledTimes(1);
  });

  it('skips repeats, handled events and disabled bindings', () => {
    const handler = vi.fn();
    const off = vi.fn();
    render(
      <Harness
        bindings={[
          { combo: 'x', handler },
          { combo: 'y', handler: off, enabled: false },
        ]}
      />,
    );
    fireEvent.keyDown(document.body, { key: 'x', repeat: true });
    fireEvent.keyDown(document.body, { key: 'y' });
    const stop = (event: Event): void => event.preventDefault();
    document.body.addEventListener('keydown', stop);
    fireEvent.keyDown(document.body, { key: 'x' });
    document.body.removeEventListener('keydown', stop);
    expect(handler).not.toHaveBeenCalled();
    expect(off).not.toHaveBeenCalled();
  });

  it('is silent while a modal is open unless the binding opts in', () => {
    const plain = vi.fn();
    const modal = vi.fn();
    render(
      <Harness
        bindings={[
          { combo: 'd', handler: plain },
          { combo: 'e', handler: modal, allowInModal: true },
        ]}
      />,
    );
    const release = pushModalLayer(document.createElement('dialog'));
    fireEvent.keyDown(document.body, { key: 'd' });
    fireEvent.keyDown(document.body, { key: 'e' });
    release();
    expect(plain).not.toHaveBeenCalled();
    expect(modal).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: 'd' });
    expect(plain).toHaveBeenCalledTimes(1);
  });

  it('removes its listener on unmount and when disabled', () => {
    const handler = vi.fn();
    const { unmount, rerender } = render(<Harness bindings={[{ combo: 'b', handler }]} />);
    rerender(<Harness bindings={[{ combo: 'b', handler }]} enabled={false} />);
    fireEvent.keyDown(document.body, { key: 'b' });
    expect(handler).not.toHaveBeenCalled();
    rerender(<Harness bindings={[{ combo: 'b', handler }]} />);
    unmount();
    fireEvent.keyDown(document.body, { key: 'b' });
    expect(handler).not.toHaveBeenCalled();
  });
});

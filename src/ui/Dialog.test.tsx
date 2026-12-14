import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog } from './Dialog';
import type { DialogProps } from './Dialog';
import { Drawer } from './Drawer';
import { isModalOpen } from './layers';
import { Menu, MenuItem } from './Menu';

type DialogPrototype = {
  showModal?: (this: HTMLDialogElement) => void;
  close?: (this: HTMLDialogElement) => void;
};

/** jsdom does not implement the modal dialog API; this is the smallest faithful stand-in. */
function installDialogPolyfill(): () => void {
  const proto = HTMLDialogElement.prototype as unknown as DialogPrototype;
  const original = { showModal: proto.showModal, close: proto.close };
  proto.showModal = vi.fn(function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  proto.close = vi.fn(function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  });
  return () => {
    proto.showModal = original.showModal;
    proto.close = original.close;
  };
}

function Harness(props: Partial<DialogProps>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open settings</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Indicator settings" description="Applies to the active chart." footer={<Button onClick={() => setOpen(false)}>Done</Button>} {...props}>
        <input aria-label="Length" />
        <button type="button">Reset</button>
      </Dialog>
    </>
  );
}

describe.each([
  ['native showModal (polyfilled)', true],
  ['scripted fallback', false],
])('Dialog with %s', (_name, polyfill) => {
  let restore = (): void => {};
  beforeEach(() => {
    restore = polyfill ? installDialogPolyfill() : () => {};
  });
  afterEach(() => {
    cleanup();
    restore();
  });

  it('is unmounted while closed', () => {
    render(<Harness />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(isModalOpen()).toBe(false);
  });

  it('opens as a modal labelled by its title and described by its description', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open settings' }));

    const dialog = screen.getByRole('dialog', { name: 'Indicator settings' });
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Applies to the active chart.');
    expect(within(dialog).getByRole('heading', { name: 'Indicator settings' })).toBeInTheDocument();
    expect(isModalOpen()).toBe(true);
    if (polyfill) expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledTimes(1);
    else expect(dialog).toHaveClass('k-modal--fallback');
  });

  it('moves focus to the first control in the body and locks page scroll', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(screen.getByLabelText('Length')).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe('hidden');
  });

  it('closes from the header button and restores focus and scrolling', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open settings' });
    await user.click(opener);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe('');
    expect(isModalOpen()).toBe(false);
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open settings' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog');
    if (polyfill) fireEvent(dialog, new Event('cancel', { cancelable: true }));
    else await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('closes on a backdrop click but not on a click inside', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('dialog'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ignores a drag that starts inside and ends on the backdrop', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.mouseDown(screen.getByLabelText('Length'));
    fireEvent.click(dialog);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('cannot be dismissed when dismissable is false', async () => {
    const user = userEvent.setup();
    render(<Harness dismissable={false} />);
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    const dialog = screen.getByRole('dialog');
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    if (polyfill) {
      const allowed = fireEvent(dialog, new Event('cancel', { cancelable: true }));
      expect(allowed).toBe(false);
    } else {
      await user.keyboard('{Escape}');
    }
    await user.click(dialog);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps Tab inside the dialog in fallback mode', async () => {
    if (polyfill) return;
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    const done = screen.getByRole('button', { name: 'Done' });
    done.focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(done).toHaveFocus();
  });

  it('hosts menus inside the dialog so they stay interactive', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Dialog open onClose={() => {}} title="Settings">
        <Menu trigger={<Button>Line style</Button>} label="Line style">
          <MenuItem onSelect={onSelect}>Dashed</MenuItem>
        </Menu>
      </Dialog>,
    );
    await user.click(screen.getByRole('button', { name: 'Line style' }));
    const menu = screen.getByRole('menu');
    expect(screen.getByRole('dialog', { name: 'Settings' })).toContainElement(menu);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  });
});

describe('ConfirmDialog', () => {
  let restore = (): void => {};
  beforeEach(() => {
    restore = installDialogPolyfill();
  });
  afterEach(() => {
    cleanup();
    restore();
  });

  it('focuses the least destructive action and reports the choice', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog open danger title="Delete layout?" message="This cannot be undone." confirmLabel="Delete layout" cancelLabel="Keep layout" onConfirm={onConfirm} onCancel={onCancel} />);
    const dialog = screen.getByRole('dialog', { name: 'Delete layout?' });
    expect(within(dialog).getByText('This cannot be undone.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep layout' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Delete layout' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Keep layout' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('blocks both actions while busy', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog open busy title="Reset account?" onConfirm={onConfirm} onCancel={onCancel} />);
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    await user.click(confirm);
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });
});

describe('Drawer', () => {
  it('is a labelled modal that closes on Escape and restores focus', async () => {
    const user = userEvent.setup();
    function DrawerHarness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Button onClick={() => setOpen(true)}>Watchlist</Button>
          <Drawer open={open} onClose={() => setOpen(false)} title="Watchlist panel" side="bottom">
            <button type="button">Add symbol</button>
          </Drawer>
        </>
      );
    }
    render(<DrawerHarness />);
    const opener = screen.getByRole('button', { name: 'Watchlist' });
    await user.click(opener);
    const drawer = screen.getByRole('dialog', { name: 'Watchlist panel' });
    expect(drawer).toHaveClass('k-modal--drawer-bottom');
    expect(screen.getByRole('button', { name: 'Add symbol' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

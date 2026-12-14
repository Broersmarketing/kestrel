import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from './Button';
import { Menu, MenuItem } from './Menu';
import { Popover } from './Popover';

describe('Popover', () => {
  it('renders in a portal, focuses the first control and wires ARIA to the trigger', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <Popover trigger={<Button>Options</Button>} aria-label="Options panel">
        <input aria-label="Name" />
        <button type="button">Apply</button>
      </Popover>,
    );
    const trigger = screen.getByRole('button', { name: 'Options' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    await user.click(trigger);
    const panel = screen.getByRole('dialog', { name: 'Options panel' });
    expect(container).not.toContainElement(panel);
    expect(document.body).toContainElement(panel);
    expect(screen.getByLabelText('Name')).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    render(
      <Popover trigger={<Button>Options</Button>} aria-label="Options panel">
        <input aria-label="Name" />
      </Popover>,
    );
    const trigger = screen.getByRole('button', { name: 'Options' });
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes when Tab leaves the panel', async () => {
    const user = userEvent.setup();
    render(
      <Popover trigger={<Button>Options</Button>} aria-label="Options panel">
        <input aria-label="Name" />
        <button type="button">Apply</button>
      </Popover>,
    );
    const trigger = screen.getByRole('button', { name: 'Options' });
    await user.click(trigger);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Apply' })).toHaveFocus();
    await user.tab();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes when focus moves outside', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Popover trigger={<Button>Options</Button>} aria-label="Options panel">
          <input aria-label="Name" />
        </Popover>
        <button type="button">Other</button>
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Options' }));
    act(() => screen.getByRole('button', { name: 'Other' }).focus());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus();
  });

  it('gives function children a close handle and reports open changes', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Popover trigger={<Button>Options</Button>} aria-label="Options panel" onOpenChange={onOpenChange}>
        {({ close }) => (
          <button type="button" onClick={close}>
            Done
          </button>
        )}
      </Popover>,
    );
    await user.click(screen.getByRole('button', { name: 'Options' }));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Options' })).toHaveFocus();
  });

  it('treats a nested menu as part of the popover', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Popover trigger={<Button>Options</Button>} aria-label="Options panel">
        <Menu trigger={<Button>More</Button>} label="More actions">
          <MenuItem onSelect={onSelect}>Rename</MenuItem>
        </Menu>
      </Popover>,
    );
    await user.click(screen.getByRole('button', { name: 'Options' }));
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('dialog', { name: 'Options panel' })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Options panel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More' })).toHaveFocus();
  });

  it('positions a controlled popover at an anchor point', () => {
    render(
      <Popover open anchor={{ x: 120, y: 80 }} aria-label="Context" placement="bottom-start" offset={0}>
        <button type="button">Item</button>
      </Popover>,
    );
    const panel = screen.getByRole('dialog', { name: 'Context' });
    expect(panel.style.left).toBe('120px');
    expect(panel.style.top).toBe('80px');
  });

  describe('repositioning', () => {
    let frames: FrameRequestCallback[] = [];
    beforeEach(() => {
      frames = [];
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback);
        return frames.length;
      });
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('follows page scrolling and resizing but ignores scrolling inside the panel', () => {
      render(
        <Popover open anchor={{ x: 10, y: 10 }} aria-label="Long list">
          <button type="button">Item</button>
        </Popover>,
      );
      const panel = screen.getByRole('dialog', { name: 'Long list' });

      // The panel scrolling its own content must not re-measure it (that would reset the scroll).
      fireEvent.scroll(panel);
      fireEvent.scroll(screen.getByRole('button', { name: 'Item' }));
      expect(frames).toHaveLength(0);

      fireEvent.scroll(document);
      expect(frames).toHaveLength(1);
      act(() => frames.splice(0).forEach((frame) => frame(0)));
      fireEvent(window, new Event('resize'));
      expect(frames).toHaveLength(1);
    });

    it('keeps the panel scroll offset when it re-measures', () => {
      render(
        <Popover open anchor={{ x: 10, y: 10 }} aria-label="Long list">
          <button type="button">Item</button>
        </Popover>,
      );
      const panel = screen.getByRole('dialog', { name: 'Long list' });
      // Emulate a browser: measuring without the height limit forces layout, which clamps the
      // panel's scroll offset back to zero.
      let offset = 120;
      Object.defineProperty(panel, 'scrollTop', {
        configurable: true,
        get: () => offset,
        set: (value: number) => {
          offset = value;
        },
      });
      Object.defineProperty(panel, 'offsetHeight', {
        configurable: true,
        get: () => {
          offset = 0;
          return 900;
        },
      });

      fireEvent(window, new Event('resize'));
      act(() => frames.splice(0).forEach((frame) => frame(0)));
      expect(offset).toBe(120);
    });
  });
});

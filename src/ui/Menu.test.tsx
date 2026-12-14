import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Button } from './Button';
import { Menu, MenuCheckboxItem, MenuGroup, MenuItem, MenuRadioItem, MenuSeparator } from './Menu';

interface HarnessProps {
  onSelect?: (name: string) => void;
}

function Harness({ onSelect = () => {} }: HarnessProps) {
  const [style, setStyle] = useState('candles');
  const [volume, setVolume] = useState(false);
  return (
    <>
      <Menu trigger={<Button>Actions</Button>} label="Chart actions">
        <MenuItem onSelect={() => onSelect('save')}>Save layout</MenuItem>
        <MenuItem onSelect={() => onSelect('share')} disabled>
          Share
        </MenuItem>
        <MenuItem onSelect={() => onSelect('duplicate')}>Duplicate</MenuItem>
        <MenuSeparator />
        <MenuGroup label="Style">
          <MenuRadioItem checked={style === 'candles'} onSelect={() => setStyle('candles')} closeOnSelect={false}>
            Candles
          </MenuRadioItem>
          <MenuRadioItem checked={style === 'line'} onSelect={() => setStyle('line')} closeOnSelect={false}>
            Line
          </MenuRadioItem>
        </MenuGroup>
        <MenuCheckboxItem checked={volume} onCheckedChange={setVolume}>
          Volume
        </MenuCheckboxItem>
        <MenuItem destructive onSelect={() => onSelect('delete')}>
          Delete layout
        </MenuItem>
      </Menu>
      <button type="button">Elsewhere</button>
    </>
  );
}

describe('Menu', () => {
  it('opens from the trigger, labels the menu and focuses the first item', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Actions' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    const menu = screen.getByRole('menu', { name: 'Chart actions' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', menu.id);
    expect(screen.getByRole('menuitem', { name: 'Save layout' })).toHaveFocus();
  });

  it('moves with the arrow keys, skipping disabled items and wrapping', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Delete layout' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Save layout' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Delete layout' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('menuitem', { name: 'Save layout' })).toHaveFocus();
    expect(screen.getByRole('menuitem', { name: 'Share' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('opens with ArrowDown on the first item and ArrowUp on the last', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Actions' });
    trigger.focus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Delete layout' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Save layout' })).toHaveFocus();
  });

  it('jumps to items by typing, cycling on a repeated letter', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));

    await user.keyboard('d');
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus();
    await user.keyboard('d');
    expect(screen.getByRole('menuitem', { name: 'Delete layout' })).toHaveFocus();
    await user.keyboard('d');
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus();
  });

  it('matches multi-letter typeahead and never lands on disabled items', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.keyboard('de');
    expect(screen.getByRole('menuitem', { name: 'Delete layout' })).toHaveFocus();
    await user.keyboard('{Home}');
    // "sh" would match the disabled "Share"; focus must stay put.
    await new Promise((resolve) => setTimeout(resolve, 650));
    await user.keyboard('sh');
    expect(screen.getByRole('menuitem', { name: 'Save layout' })).toHaveFocus();
  });

  it('activates with Enter, closes and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    const trigger = screen.getByRole('button', { name: 'Actions' });
    await user.click(trigger);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledWith('duplicate');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('activates with Space and by click', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    const trigger = screen.getByRole('button', { name: 'Actions' });
    await user.click(trigger);
    await user.keyboard(' ');
    expect(onSelect).toHaveBeenLastCalledWith('save');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(trigger);
    await user.click(screen.getByRole('menuitem', { name: 'Delete layout' }));
    expect(onSelect).toHaveBeenLastCalledWith('delete');
    expect(trigger).toHaveFocus();
  });

  it('does not activate disabled items', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Share' }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('exposes radio and checkbox state and keeps the menu open for toggles', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const candles = screen.getByRole('menuitemradio', { name: 'Candles' });
    const line = screen.getByRole('menuitemradio', { name: 'Line' });
    expect(candles).toHaveAttribute('aria-checked', 'true');
    expect(line).toHaveAttribute('aria-checked', 'false');
    await user.click(line);
    expect(line).toHaveAttribute('aria-checked', 'true');
    expect(candles).toHaveAttribute('aria-checked', 'false');

    const volume = screen.getByRole('menuitemcheckbox', { name: 'Volume' });
    expect(volume).toHaveAttribute('aria-checked', 'false');
    await user.click(volume);
    expect(volume).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Style' })).toBeInTheDocument();
    expect(screen.getByRole('separator')).toBeInTheDocument();
  });

  it('closes on Escape and on Tab, returning focus to the trigger', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Actions' });
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.keyboard('{Tab}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes when the pointer goes down outside', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
  });

  it('toggles closed when the trigger is clicked again', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Actions' });
    await user.click(trigger);
    await user.click(trigger);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('scrolls the item it moves to into view, but not an item focused by hovering', async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      render(<Harness />);
      await user.click(screen.getByRole('button', { name: 'Actions' }));
      // Opening reveals the initially focused item.
      expect(scrollIntoView.mock.instances).toEqual([screen.getByRole('menuitem', { name: 'Save layout' })]);

      await user.keyboard('{End}');
      expect(scrollIntoView.mock.instances[1]).toBe(screen.getByRole('menuitem', { name: 'Delete layout' }));
      await user.keyboard('d');
      expect(scrollIntoView.mock.instances[2]).toBe(screen.getByRole('menuitem', { name: 'Duplicate' }));
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest', inline: 'nearest' });

      await user.hover(screen.getByRole('menuitemradio', { name: 'Line' }));
      expect(screen.getByRole('menuitemradio', { name: 'Line' })).toHaveFocus();
      expect(scrollIntoView).toHaveBeenCalledTimes(3);
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });
});

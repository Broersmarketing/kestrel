import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { UiGallery } from './Gallery';
import { ICON_NAMES } from './icons';
import { dismissToast } from './toastStore';

describe('UiGallery', () => {
  let errors: ReturnType<typeof vi.spyOn>;
  let warnings: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.documentElement.dataset.theme = 'dark';
    delete document.documentElement.dataset.palette;
  });

  afterEach(() => {
    act(() => dismissToast());
    errors.mockRestore();
    warnings.mockRestore();
  });

  it('renders every section in StrictMode without React warnings', () => {
    render(
      <StrictMode>
        <UiGallery />
      </StrictMode>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Kestrel UI kit' })).toBeInTheDocument();
    for (const title of ['Icons', 'Button', 'IconButton', 'Tooltip', 'Popover', 'Menu', 'Tabs', 'SegmentedControl', 'Form fields', 'Toasts']) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    }
    for (const name of ICON_NAMES) expect(screen.getByText(name, { selector: '.k-gallery__icon span' })).toBeInTheDocument();
    expect(errors).not.toHaveBeenCalled();
    expect(warnings).not.toHaveBeenCalled();
  });

  it('switches theme and palette on the document and restores them on unmount', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<UiGallery />);
    const root = document.documentElement;
    expect(root.dataset.theme).toBe('dark');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Theme' })).getByRole('radio', { name: 'Light' }));
    expect(root.dataset.theme).toBe('light');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Direction palette' })).getByRole('radio', { name: 'Blue / orange' }));
    expect(root.dataset.palette).toBe('cb');
    unmount();
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.palette).toBeUndefined();
    expect(errors).not.toHaveBeenCalled();
  });

  it('opens its overlays without warnings', async () => {
    const user = userEvent.setup();
    render(<UiGallery />);
    await user.click(screen.getByRole('button', { name: 'Chart type' }));
    expect(screen.getByRole('menu', { name: 'Chart type' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Open dialog' }));
    const dialog = screen.getByRole('dialog', { name: 'Indicator settings' });
    await user.click(within(dialog).getByRole('button', { name: 'Raise a toast' }));
    // Toasts move into the open modal so they stay visible and usable.
    expect(within(dialog).getByText('Toast above the dialog')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Toast above the dialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Right drawer' }));
    expect(screen.getByRole('dialog', { name: 'Watchlist' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Break this panel' }));
    expect(screen.getByText('This panel stopped working')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reload panel' }));
    expect(screen.getByText('This panel is healthy.')).toBeInTheDocument();
    expect(warnings).not.toHaveBeenCalled();
  });
});

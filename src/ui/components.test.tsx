import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { SERIES_COLORS } from '../palette';
import { Badge } from './Badge';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { ColorSwatchPicker } from './ColorSwatchPicker';
import { Divider } from './Divider';
import { EmptyState } from './EmptyState';
import { ErrorBoundary } from './ErrorBoundary';
import { Kbd } from './Kbd';
import { ScrollArea } from './ScrollArea';
import { Select } from './Select';
import { Skeleton } from './Skeleton';
import { Spinner } from './Spinner';
import { Switch } from './Switch';
import { TextField } from './TextField';
import { VisuallyHidden } from './VisuallyHidden';

describe('Button', () => {
  it('defaults to type=button and forwards ref, class and props', async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLButtonElement>();
    const onClick = vi.fn();
    render(
      <Button ref={ref} className="extra" variant="primary" size="lg" fullWidth leadingIcon="plus" onClick={onClick} data-testid="b">
        Add symbol
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Add symbol' });
    expect(ref.current).toBe(button);
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveClass('k-btn', 'k-btn--primary', 'k-btn--lg', 'k-btn--full', 'extra');
    expect(button.querySelector('svg[data-icon="plus"]')).not.toBeNull();
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('reports busy and ignores clicks while loading, keeping its name', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Place order
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Place order' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it.each(['primary', 'secondary', 'ghost', 'danger', 'buy', 'sell'] as const)('renders the %s variant', (variant) => {
    render(<Button variant={variant}>Go</Button>);
    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass(`k-btn--${variant}`);
  });
});

describe('TextField', () => {
  it('links label, hint and error to the input', () => {
    const { rerender } = render(<TextField label="Layout name" hint="Shown in the switcher" />);
    const input = screen.getByRole('textbox', { name: 'Layout name' });
    expect(input).toHaveAccessibleDescription('Shown in the switcher');
    expect(input).not.toHaveAttribute('aria-invalid');
    rerender(<TextField label="Layout name" hint="Shown in the switcher" error="Enter a name" />);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a name');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name');
  });

  it('reports edits and clears with the clear button, refocusing the input', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<TextField label="Search" clearable leadingIcon="search" onValueChange={onValueChange} />);
    const input = screen.getByRole('textbox', { name: 'Search' });
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    await user.type(input, 'kst');
    expect(onValueChange).toHaveBeenLastCalledWith('kst');
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onValueChange).toHaveBeenLastCalledWith('');
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
  });

  it('works controlled and keeps a hidden label accessible', async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [value, setValue] = useState('abc');
      return <TextField label="Symbol" hideLabel value={value} onValueChange={(next) => setValue(next.toUpperCase())} />;
    }
    render(<Controlled />);
    const input = screen.getByRole('textbox', { name: 'Symbol' });
    await user.type(input, 'd');
    expect(input).toHaveValue('ABCD');
  });
});

describe('Select', () => {
  it('renders options, a placeholder and reports the chosen value', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Select label="Asset class" placeholder="Choose…" defaultValue="" onValueChange={onValueChange} options={[{ value: 'stock', label: 'Stocks' }, { value: 'fx', label: 'Forex', disabled: true }]} error="Pick one" />);
    const select = screen.getByRole('combobox', { name: 'Asset class' });
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select).toHaveAccessibleDescription('Pick one');
    expect(screen.getByRole('option', { name: 'Forex' })).toBeDisabled();
    await user.selectOptions(select, 'stock');
    expect(onValueChange).toHaveBeenCalledWith('stock');
  });
});

describe('Switch', () => {
  it('toggles with click and keyboard and exposes aria-checked', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Switch label="Price alerts" onCheckedChange={onCheckedChange} />);
    const control = screen.getByRole('switch', { name: 'Price alerts' });
    expect(control).toHaveAttribute('aria-checked', 'false');
    await user.click(control);
    expect(control).toHaveAttribute('aria-checked', 'true');
    control.focus();
    await user.keyboard(' ');
    expect(control).toHaveAttribute('aria-checked', 'false');
    await user.click(screen.getByText('Price alerts'));
    expect(control).toHaveAttribute('aria-checked', 'true');
    expect(onCheckedChange.mock.calls).toEqual([[true], [false], [true]]);
  });

  it('stays put when controlled or disabled', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    const { rerender } = render(<Switch label="Grid" checked={false} onCheckedChange={onCheckedChange} />);
    await user.click(screen.getByRole('switch'));
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    rerender(<Switch label="Grid" checked={false} onCheckedChange={onCheckedChange} disabled />);
    await user.click(screen.getByRole('switch'));
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
  });
});

describe('Checkbox', () => {
  it('toggles through its label and supports the mixed state', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    const { rerender } = render(<Checkbox label="Confirm orders" onCheckedChange={onCheckedChange} />);
    const box = screen.getByRole('checkbox', { name: 'Confirm orders' });
    await user.click(screen.getByText('Confirm orders'));
    expect(box).toBeChecked();
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    rerender(<Checkbox label="Confirm orders" indeterminate onCheckedChange={onCheckedChange} />);
    expect(box).toBePartiallyChecked();
  });
});

describe('ColorSwatchPicker', () => {
  function Harness({ onChange }: { onChange?: (color: string) => void }) {
    const [color, setColor] = useState<string>(SERIES_COLORS[0]);
    return (
      <ColorSwatchPicker
        value={color}
        onChange={(next) => {
          setColor(next);
          onChange?.(next);
        }}
      />
    );
  }

  it('is a radiogroup of named swatches with a check mark on the selected one', () => {
    render(<Harness />);
    expect(screen.getByRole('radiogroup', { name: 'Colour' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(SERIES_COLORS.length);
    const blue = screen.getByRole('radio', { name: 'Blue' });
    expect(blue).toHaveAttribute('aria-checked', 'true');
    expect(blue.querySelector('svg[data-icon="check"]')).not.toBeNull();
    expect(blue.style.getPropertyValue('--k-swatch')).toBe(SERIES_COLORS[0]);
    const amber = screen.getByRole('radio', { name: 'Amber' });
    expect(amber).toHaveAttribute('aria-checked', 'false');
    expect(amber.querySelector('svg')).toBeNull();
    expect(blue).toHaveAttribute('tabindex', '0');
    expect(amber).toHaveAttribute('tabindex', '-1');
  });

  it('selects by click and by arrow keys with wrapping', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(screen.getByRole('radio', { name: 'Teal' }));
    expect(onChange).toHaveBeenLastCalledWith(SERIES_COLORS[3]);
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith(SERIES_COLORS[4]);
    expect(screen.getByRole('radio', { name: 'Pink' })).toHaveFocus();
    await user.keyboard('{End}{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith(SERIES_COLORS[0]);
    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith(SERIES_COLORS[SERIES_COLORS.length - 1]);
  });

  it('matches the value case-insensitively and falls back to hex names', () => {
    render(<ColorSwatchPicker value="#ABCDEF" onChange={() => {}} colors={['#abcdef', '#123456']} aria-label="Custom" />);
    expect(screen.getByRole('radio', { name: '#abcdef' })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('status primitives', () => {
  it('Badge renders tone, dot and icon', () => {
    const { rerender } = render(
      <Badge tone="up" dot>
        Market open
      </Badge>,
    );
    const badge = screen.getByText('Market open');
    expect(badge).toHaveClass('k-badge', 'k-badge--up');
    expect(badge.querySelector('.k-badge__dot')).not.toBeNull();
    rerender(
      <Badge tone="info" icon="flask">
        Market open
      </Badge>,
    );
    expect(badge.querySelector('svg[data-icon="flask"]')).not.toBeNull();
    expect(badge.querySelector('.k-badge__dot')).toBeNull();
  });

  it('Kbd renders one cap per key of a combo', () => {
    const { container } = render(<Kbd combo="mod+shift+k" />);
    expect(Array.from(container.querySelectorAll('kbd')).map((el) => el.textContent)).toEqual(['Ctrl', 'Shift', 'K']);
    render(<Kbd>Esc</Kbd>);
    expect(screen.getByText('Esc').tagName).toBe('KBD');
  });

  it('Spinner is a labelled status, or hidden when decorative', () => {
    const { rerender } = render(<Spinner label="Loading chart data" />);
    expect(screen.getByRole('status', { name: 'Loading chart data' })).toBeInTheDocument();
    rerender(<Spinner label="" />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('Skeleton is hidden from assistive technology and sized by props', () => {
    const { container } = render(<Skeleton variant="circle" width={40} />);
    const el = container.firstElementChild as HTMLElement;
    expect(el).toHaveAttribute('aria-hidden', 'true');
    expect(el).toHaveClass('k-skeleton--circle');
    expect(el.style.inlineSize).toBe('40px');
    expect(el.style.blockSize).toBe('40px');
  });

  it('VisuallyHidden, Divider and ScrollArea pass props through', () => {
    render(
      <>
        <VisuallyHidden>Only for screen readers</VisuallyHidden>
        <Divider decorative={false} orientation="vertical" data-testid="divider" />
        <ScrollArea axis="both" aria-label="List" role="region" tabIndex={0} />
      </>,
    );
    expect(screen.getByText('Only for screen readers')).toHaveClass('k-visually-hidden');
    expect(screen.getByRole('separator')).toHaveAttribute('aria-orientation', 'vertical');
    expect(screen.getByRole('region', { name: 'List' })).toHaveClass('k-scroll', 'k-scroll--both');
  });
});

describe('EmptyState', () => {
  it('renders title, description and actions', async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const onClear = vi.fn();
    render(<EmptyState icon="star" title="Your watchlist is empty" description="Add symbols to follow them." action={{ label: 'Add symbol', onClick: onAdd }} secondaryAction={{ label: 'Clear search', onClick: onClear }} />);
    expect(screen.getByText('Your watchlist is empty')).toBeInTheDocument();
    expect(screen.getByText('Add symbols to follow them.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add symbol' }));
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('announces the danger tone as an alert', () => {
    render(<EmptyState tone="danger" title="Could not load history" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load history');
  });
});

describe('ErrorBoundary', () => {
  function Flaky({ fail }: { fail: boolean }) {
    if (fail) throw new Error('boom');
    return <p>Panel content</p>;
  }

  it('shows a retry state and re-mounts the children on "Reload panel"', async () => {
    const user = userEvent.setup();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    function Harness() {
      const [fail, setFail] = useState(true);
      return (
        <ErrorBoundary onError={onError} onReset={() => setFail(false)}>
          <Flaky fail={fail} />
        </ErrorBoundary>
      );
    }
    render(<Harness />);
    expect(screen.getByRole('alert')).toHaveTextContent('This panel stopped working');
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toBeInstanceOf(Error);
    await user.click(screen.getByRole('button', { name: 'Reload panel' }));
    expect(screen.getByText('Panel content')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('clears the error when resetKeys change and supports a custom fallback', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <ErrorBoundary resetKeys={['AAPL']} fallback={(error) => <p>Failed: {error.message}</p>}>
        <Flaky fail />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Failed: boom')).toBeInTheDocument();
    rerender(
      <ErrorBoundary resetKeys={['MSFT']} fallback={(error) => <p>Failed: {error.message}</p>}>
        <Flaky fail={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Panel content')).toBeInTheDocument();
    consoleError.mockRestore();
  });
});

describe('focus styling hooks', () => {
  it('keeps disabled buttons out of the click path', () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Nope
      </Button>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Nope' }));
    expect(onClick).not.toHaveBeenCalled();
    act(() => screen.getByRole('button', { name: 'Nope' }).focus());
    expect(screen.getByRole('button', { name: 'Nope' })).not.toHaveFocus();
  });
});

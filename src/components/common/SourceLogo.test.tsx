import { render, screen } from '@testing-library/react';
import { SourceLogo } from './SourceLogo';

describe('SourceLogo', () => {
  it('shows the provider of each ticker as a named image, with the name on hover', () => {
    render(
      <p>
        <span data-testid="aapl">
          AAPL
          <SourceLogo symbol="AAPL" />
        </span>
        <SourceLogo symbol="BTCUSDT" />
        <SourceLogo symbol="btc-perp" />
      </p>,
    );
    expect(screen.getByRole('img', { name: 'Yahoo Finance' }).closest('.k-source-logo')).toHaveAttribute('data-source', 'yahoo');
    expect(screen.getByRole('img', { name: 'Binance Spot' }).closest('.k-source-logo')).toHaveAttribute('title', 'Data from Binance Spot');
    expect(screen.getByRole('img', { name: 'Binance' }).closest('.k-source-logo')).toHaveAttribute('data-source', 'binance');
    // The logo adds no text: the ticker reads (and copies) as before.
    expect(screen.getByTestId('aapl').textContent).toBe('AAPL');
  });

  it('draws nothing for an unknown ticker', () => {
    const { container } = render(<SourceLogo symbol="NOPE" />);
    expect(container).toBeEmptyDOMElement();
  });
});

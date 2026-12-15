import { useEffect, useState } from 'react';
import { saveProfile, useAccountStore } from '../../account';
import type { AccountUser, ChartDefaults, MarketId } from '../../account';
import { navigate } from '../../app/router';
import { getSymbol } from '../../data';
import { useUiStore } from '../../store';
import { Button, Icon, Spinner } from '../../ui';
import { barsLabel } from '../chart/lib/labels';
import { LiveChart } from '../home/LiveChart';
import { PageShell } from '../pages/PageShell';
import { ChartFields, LookFields, MarketsField } from './PreferenceFields';
import './account.css';

/** The preview of the starting chart: the real chart of the chosen symbol, in the chosen look. */
export function ChartPreview({ chart }: { chart: ChartDefaults }) {
  const info = getSymbol(chart.symbol);
  if (!info) return <p className="k-prefs__preview-missing">This browser does not know {chart.symbol}, so there is no preview. The preference is kept.</p>;
  return (
    <figure className="k-prefs__preview">
      <figcaption>
        <strong>{info.symbol}</strong> {info.name} · {barsLabel(chart.interval)}
      </figcaption>
      <div className="k-prefs__preview-chart">
        <LiveChart symbol={chart.symbol} interval={chart.interval} chartType={chart.chartType} label={`Preview: ${info.symbol}, ${barsLabel(chart.interval)}`} />
      </div>
    </figure>
  );
}

function Questions({ user }: { user: AccountUser }) {
  const [markets, setMarkets] = useState<MarketId[]>(user.preferences.markets);
  const [chart, setChart] = useState<ChartDefaults>(user.preferences.chart);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { theme, palette } = useUiStore.getState();
    const result = await saveProfile({ preferences: { theme, palette, markets, chart } }, { apply: true });
    if (result.ok) {
      navigate('charts');
      return;
    }
    setBusy(false);
    setError(result.message);
  };

  return (
    <div className="k-setup">
      <header className="k-setup__head">
        <h1>Welcome, {user.name}</h1>
        <p className="k-page__lede">Three questions set Kestrel up your way. You can change every answer later, under your name at the top right.</p>
      </header>
      <div className="k-setup__body">
        <div className="k-setup__questions">
          <section className="k-setup__question" aria-labelledby="setup-look">
            <h2 id="setup-look">How should it look?</h2>
            <p>This page changes as you choose.</p>
            <LookFields />
          </section>
          <section className="k-setup__question" aria-labelledby="setup-markets">
            <h2 id="setup-markets">Which markets do you follow?</h2>
            <p>Kestrel makes a “My markets” watchlist from your picks. Choose as many as you like, or none.</p>
            <MarketsField value={markets} onChange={setMarkets} />
          </section>
          <section className="k-setup__question" aria-labelledby="setup-chart">
            <h2 id="setup-chart">Which chart do you start with?</h2>
            <p>The workspace opens on it. The preview shows real prices.</p>
            <ChartFields value={chart} onChange={setChart} />
          </section>
        </div>
        <aside className="k-setup__preview" aria-label="Preview of your starting chart">
          <ChartPreview chart={chart} />
        </aside>
      </div>
      <footer className="k-setup__actions">
        {error ? (
          <p className="k-auth__error" role="alert">
            <Icon name="warning" size={16} />
            <span>{error}</span>
          </p>
        ) : null}
        <Button variant="primary" size="lg" trailingIcon="arrow-right" loading={busy} onClick={() => void save()}>
          Save and open the charts
        </Button>
        <Button variant="ghost" size="lg" onClick={() => navigate('home')}>
          Skip for now
        </Button>
      </footer>
    </div>
  );
}

/**
 * The questions after signing up ('/welcome'): look, markets, starting chart. Saving puts all
 * three to work in this browser and opens the charts. Only for someone signed in: a visitor is
 * sent to the sign-up page.
 */
export function OnboardingPage() {
  const status = useAccountStore((state) => state.status);
  const user = useAccountStore((state) => state.user);
  useEffect(() => {
    if (status === 'guest') navigate('signup', { replace: true });
  }, [status]);
  return (
    <PageShell title="Set up Kestrel" nav="quiet" width="wide">
      {user ? (
        <Questions user={user} />
      ) : (
        <div className="k-page__waiting">
          <Spinner label="Loading your account" />
        </div>
      )}
    </PageShell>
  );
}

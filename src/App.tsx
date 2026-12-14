import { useEffect } from 'react';
import { AlertToasts } from './components/alerts/AlertToasts';
import { AlertsDialog } from './components/alerts/AlertsDialog';
import { CompareDialog } from './components/chart/CompareDialog';
import { AppShell } from './components/layout/AppShell';
import { DocumentTitle } from './components/layout/DocumentTitle';
import { GlobalHotkeys } from './components/layout/GlobalHotkeys';
import { TradeToasts } from './components/layout/TradeToasts';
import { LayoutDialogs } from './components/layouts/LayoutDialogs';
import { QuickSearchDialog } from './components/search/QuickSearchDialog';
import { SymbolSearchDialog } from './components/search/SymbolSearchDialog';
import { ChartSettingsDialog } from './components/settings/ChartSettingsDialog';
import { AboutDataDialog } from './components/settings/AboutDataDialog';
import { ResetDataDialog } from './components/settings/ResetDataDialog';
import { ShortcutsDialog } from './components/settings/ShortcutsDialog';
import { reloadApp } from './components/settings/reload';
import { startServices } from './store';
import { EmptyState, ErrorBoundary, Toaster, UiGallery } from './ui';
import './App.css';

/** True when the URL asks for the UI kit gallery (`?gallery`) instead of the app. */
function wantsGallery(): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('gallery');
}

/** Last-resort fallback when the shell itself fails to render. */
function CrashScreen() {
  return (
    <div className="k-app-crash">
      <EmptyState
        tone="danger"
        icon="warning"
        title="Kestrel stopped working"
        description="Something went wrong while drawing the workspace. Your watchlists, layouts and paper account are still stored in this browser."
        action={{ label: 'Reload Kestrel', icon: 'refresh', onClick: reloadApp }}
      />
    </div>
  );
}

/** The workspace: shell, app-wide dialogs, hotkeys, trade notifications and background services. */
function Workspace() {
  // Theme sync, order matching and price alerts. `startServices` is idempotent and returns its own stop
  // function, so the double invocation of effects in StrictMode starts them exactly once.
  useEffect(() => startServices(), []);

  return (
    <>
      <ErrorBoundary fallback={() => <CrashScreen />}>
        <AppShell />
        <SymbolSearchDialog />
        <QuickSearchDialog />
        <CompareDialog />
        <AlertsDialog />
        <ChartSettingsDialog />
        <LayoutDialogs />
        <ShortcutsDialog />
        <AboutDataDialog />
        <ResetDataDialog />
        <GlobalHotkeys />
      </ErrorBoundary>
      <TradeToasts />
      <AlertToasts />
      <DocumentTitle />
      <Toaster />
    </>
  );
}

/**
 * Root of Kestrel. Renders the workspace, or the UI kit gallery when the URL has `?gallery`.
 * Prices come from Yahoo Finance (US markets streamed in real time while its stream delivers them,
 * polled otherwise; exchanges abroad delayed) and from Binance for its spot pairs and perpetuals.
 * Each is labelled with its source and how fresh it is (see src/data/sources.ts).
 */
export function App() {
  return wantsGallery() ? <UiGallery /> : <Workspace />;
}

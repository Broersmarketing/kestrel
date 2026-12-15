import { useEffect } from 'react';
import { startAccount } from './account';
import { useRoute } from './app/router';
import { AccountPage } from './components/account/AccountPage';
import { ForgotPasswordPage } from './components/account/ForgotPasswordPage';
import { LogInPage } from './components/account/LogInPage';
import { OnboardingPage } from './components/account/OnboardingPage';
import { PrivacyPage } from './components/account/PrivacyPage';
import { ResetPasswordPage } from './components/account/ResetPasswordPage';
import { SignUpPage } from './components/account/SignUpPage';
import { VerifyEmailPage } from './components/account/VerifyEmailPage';
import { HomePage } from './components/home/HomePage';
import { AlertToasts } from './components/alerts/AlertToasts';
import { AlertsDialog } from './components/alerts/AlertsDialog';
import { CompareDialog } from './components/chart/CompareDialog';
import { AppShell } from './components/layout/AppShell';
import { DocumentTitle } from './components/layout/DocumentTitle';
import { CanonicalLink } from './components/layout/CanonicalLink';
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

/** The workspace ('/charts'): shell, app-wide dialogs, hotkeys and the browser tab's live title. */
function Workspace() {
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
      <DocumentTitle />
      <CanonicalLink />
    </>
  );
}

/** The page of the current address (see app/router). */
function Page() {
  const route = useRoute();
  switch (route) {
    case 'charts':
      return <Workspace />;
    case 'signup':
      return <SignUpPage />;
    case 'login':
      return <LogInPage />;
    case 'welcome':
      return <OnboardingPage />;
    case 'account':
      return <AccountPage />;
    case 'forgot':
      return <ForgotPasswordPage />;
    case 'reset':
      return <ResetPasswordPage />;
    case 'verify':
      return <VerifyEmailPage />;
    case 'privacy':
      return <PrivacyPage />;
    default:
      return <HomePage />;
  }
}

/**
 * Kestrel itself: the current page, plus what runs on every page. Paper orders are matched, price
 * alerts fire and their notices appear wherever someone is, not only on the charts.
 */
function Kestrel() {
  // Theme sync, order matching and price alerts; and the account (who is signed in, saving the
  // look). Both starters are idempotent and return their own stop function, so the double
  // invocation of effects in StrictMode starts each exactly once.
  useEffect(() => startServices(), []);
  useEffect(() => startAccount(), []);

  return (
    <>
      <ErrorBoundary fallback={() => <CrashScreen />}>
        <Page />
      </ErrorBoundary>
      <TradeToasts />
      <AlertToasts />
      <Toaster />
    </>
  );
}

/**
 * Root of Kestrel. Renders the page of the current address (the home page, the workspace at
 * '/charts', the account pages), or the UI kit gallery when the URL has `?gallery`.
 * Prices come from Yahoo Finance (US markets streamed in real time while its stream delivers them,
 * polled otherwise; exchanges abroad delayed) and from Binance for its spot pairs and perpetuals.
 * Each is labelled with its source and how fresh it is (see src/data/sources.ts).
 */
export function App() {
  return wantsGallery() ? <UiGallery /> : <Kestrel />;
}

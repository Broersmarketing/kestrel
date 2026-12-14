import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { EmptyState } from './EmptyState';

/** Props for {@link ErrorBoundary}. */
export interface ErrorBoundaryProps {
  children: ReactNode;
  /** Heading of the default fallback. Default 'This panel stopped working'. */
  title?: string;
  /** Body text of the default fallback. */
  description?: string;
  /** Label of the retry button. Default 'Reload panel'. */
  retryLabel?: string;
  /** Size of the default fallback; use 'sm' in side panels. Default 'md'. */
  size?: 'sm' | 'md';
  /** Custom fallback. Receives the error and a `reset` function that re-mounts the children. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
  /** Called once per caught error, e.g. to log it. */
  onError?: (error: Error, info: ErrorInfo) => void;
  /** Called after the user presses the retry button, before the children re-mount. */
  onReset?: () => void;
  /** When any value in this array changes, a shown error is cleared automatically. */
  resetKeys?: readonly unknown[];
}

interface ErrorBoundaryState {
  error: Error | null;
}

function keysChanged(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean {
  if (a === b) return false;
  if (!a || !b || a.length !== b.length) return true;
  return a.some((value, index) => !Object.is(value, b[index]));
}

/**
 * Catches render errors in its subtree so one broken panel does not take down the workspace.
 * Shows an EmptyState with a "Reload panel" button that re-mounts the children.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  override componentDidUpdate(previous: ErrorBoundaryProps): void {
    if (this.state.error && keysChanged(previous.resetKeys, this.props.resetKeys)) {
      this.setState({ error: null });
    }
  }

  /** Clears the error and re-mounts the children. */
  reset = (): void => {
    this.props.onReset?.();
    this.setState({ error: null });
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(error, this.reset);
    const {
      title = 'This panel stopped working',
      description = 'Something went wrong while drawing this panel. The rest of the workspace is unaffected.',
      retryLabel = 'Reload panel',
      size = 'md',
    } = this.props;
    return <EmptyState tone="danger" icon="warning" size={size} title={title} description={description} action={{ label: retryLabel, onClick: this.reset, icon: 'refresh' }} />;
  }
}

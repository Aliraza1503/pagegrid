import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected rendering error occurred.',
    };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[PageGrid ErrorBoundary]', error, errorInfo);
  }

  private readonly handleReset = (): void => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="flex h-full w-full items-center justify-center bg-pg-bg p-6 text-pg-text"
      >
        <div className="pg-surface-raised w-full max-w-md rounded-card-lg p-6 shadow-modal">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-lg bg-pg-danger-soft text-pg-danger">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-pg-text">
            Something went wrong
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-pg-text-muted">
            PageGrid encountered an unexpected error while rendering the viewer. Your saved
            documents remain intact in local storage.
          </p>
          {this.state.message ? (
            <pre className="mt-4 max-h-28 overflow-auto rounded-lg border border-pg-border bg-pg-surface-elevated p-3 font-mono text-xs text-pg-text-muted">
              {this.state.message}
            </pre>
          ) : null}
          <div className="mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="pg-focus-ring pg-surface-raised-sm rounded-full px-4 py-2 text-sm font-medium text-pg-text transition-colors hover:text-pg-accent"
            >
              Reload page
            </button>
            <button
              type="button"
              onClick={this.handleReset}
              className="pg-focus-ring pg-pill-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Return to library
            </button>
          </div>
        </div>
      </div>
    );
  }
}

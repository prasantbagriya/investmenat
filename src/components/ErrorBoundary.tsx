import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  reloadingChunk: boolean;
}

function isDynamicChunkError(error: Error | null): boolean {
  const msg = error?.message || '';
  return (
    msg.includes('dynamically imported module') ||
    msg.includes('Loading chunk') ||
    msg.includes('Importing a module script failed')
  );
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    reloadingChunk: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
    if (isDynamicChunkError(error)) {
      const storageKey = 'last_chunk_reload_ts';
      const lastReload = parseInt(sessionStorage.getItem(storageKey) || '0', 10);
      const now = Date.now();
      if (now - lastReload > 15000) {
        sessionStorage.setItem(storageKey, now.toString());
        this.setState({ reloadingChunk: true });
        window.location.reload();
      }
    }
  }

  public render() {
    if (this.state.hasError) {
      const isChunkError = isDynamicChunkError(this.state.error);
      if (this.state.reloadingChunk) {
        return (
          <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
            <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-slate-900" />
          </div>
        );
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 max-w-md w-full text-center">
            <h2 className="text-lg font-semibold text-slate-900 mb-1.5">
              {isChunkError ? 'Failed to load view' : 'Something went wrong'}
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              {isChunkError ? 'Tap Retry to reload this page.' : 'An unexpected error occurred.'}
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => window.location.reload()}
                className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-medium py-2.5 px-4 rounded-xl text-xs transition-colors cursor-pointer"
              >
                {isChunkError ? 'Retry' : 'Reload'}
              </button>
              <button
                onClick={() => {
                  this.setState({ hasError: false, error: null, reloadingChunk: false });
                  window.location.href = '/';
                }}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-900 font-medium py-2.5 px-4 rounded-xl text-xs transition-colors cursor-pointer"
              >
                Home
              </button>
            </div>
            {this.state.error && !isChunkError && (
              <details className="mt-4 text-left">
                <summary className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer font-medium">Details</summary>
                <pre className="text-[11px] text-rose-600 bg-rose-50/70 p-2.5 rounded-xl border border-rose-200 mt-2 overflow-auto max-h-28 whitespace-pre-wrap">
                  {this.state.error.message || String(this.state.error)}
                </pre>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

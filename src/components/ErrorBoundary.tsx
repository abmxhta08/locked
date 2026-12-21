import { Component, type ReactNode } from 'react';

/** Catches render errors. After a new deploy, old lazy chunks may be gone: reload once to pick up the new version. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    const chunk = /dynamically imported module|Importing a module script failed|Loading chunk/i.test(error.message);
    if (chunk && !sessionStorage.getItem('chunk-reload')) {
      sessionStorage.setItem('chunk-reload', '1');
      location.reload();
    }
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="text-lg font-semibold">Something went wrong</div>
        <div className="max-w-xs text-sm text-muted">{this.state.error.message}</div>
        <button
          className="min-h-11 rounded-xl bg-accent px-5 font-semibold text-accent-ink"
          onClick={() => {
            sessionStorage.removeItem('chunk-reload');
            location.reload();
          }}
        >
          Reload
        </button>
      </div>
    );
  }
}

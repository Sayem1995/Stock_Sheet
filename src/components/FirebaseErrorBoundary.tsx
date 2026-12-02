import { signOut } from 'firebase/auth';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { auth } from '../firebase';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    let friendly = 'Something went wrong while syncing your store catalog.';
    const rawMessage = error.message || '';
    if (
      rawMessage.includes('INTERNAL ASSERTION FAILED') ||
      rawMessage.includes('ID: b815') ||
      rawMessage.includes('ID: ca9')
    ) {
      return {
        hasError: true,
        message: 'Your live sync session needed a quick refresh. Tap Reload StockSheet to reconnect.',
      };
    }
    try {
      const parsed = JSON.parse(rawMessage) as { error?: string; operationType?: string };
      if (parsed.error && parsed.error.toLowerCase().includes('quota')) {
        friendly = 'Daily cloud sync quota was reached. Please try again tomorrow.';
      } else if (parsed.error && parsed.error.toLowerCase().includes('permission')) {
        friendly = 'Cloud sync permission check failed. Please sign out and sign back in with Google.';
      } else if (
        parsed.error &&
        (parsed.error.includes('INTERNAL ASSERTION FAILED') ||
          parsed.error.includes('ID: b815') ||
          parsed.error.includes('ID: ca9'))
      ) {
        friendly = 'Your live sync session needed a quick refresh. Tap Reload StockSheet to reconnect.';
      }
    } catch {
      if (rawMessage) {
        friendly = rawMessage;
      }
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 text-slate-900">
          <div className="max-w-md w-full bg-white/85 backdrop-blur-2xl border border-white rounded-3xl shadow-xl p-6 space-y-4 text-center">
            <h1 className="text-lg font-bold text-slate-900">Sync Interrupted</h1>
            <p className="text-sm text-slate-600">{this.state.message}</p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full sm:w-auto inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-2xl shadow-sm transition-colors"
              >
                Reload StockSheet
              </button>
              <button
                type="button"
                onClick={() => {
                  void signOut(auth).finally(() => window.location.reload());
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-colors"
              >
                Sign Out &amp; Retry
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { resetBodyScrollLock } from '../hooks/useBodyScrollLock';
import { STORAGE_KEY } from '../types/training';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  confirmReset: boolean;
  exportStatus: string | null;
}

function getLocalDateStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    confirmReset: false,
    exportStatus: null,
  };

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    resetBodyScrollLock();
    console.error('[Calisthenics OS] Uncaught render error:', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleExportBackup = (): void => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        this.setState({ exportStatus: 'No saved data found in local storage.' });
        return;
      }
      const blob = new Blob([raw], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `calisthenics-os-backup-${getLocalDateStamp()}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      this.setState({ exportStatus: 'Backup JSON exported.' });
    } catch {
      this.setState({ exportStatus: 'Could not export local backup.' });
    }
  };

  private handleResetRequest = (): void => {
    this.setState({ confirmReset: true });
  };

  private handleCancelReset = (): void => {
    this.setState({ confirmReset: false });
  };

  private handleConfirmReset = (): void => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage access errors when resetting.
    }
    window.location.reload();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh bg-[#090B0E] text-[#F1F5F9] px-4 py-8 flex items-center justify-center pt-safe pb-safe">
        <div className="w-full max-w-[430px] rounded-2xl border border-[#1E2530] bg-[#13171E] p-6 space-y-5">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#1E2530] bg-[#191F28] px-3 py-1 text-xs font-medium text-[#EAB308]">
              <span className="h-2 w-2 rounded-full bg-[#EAB308]" />
              Recovery Screen
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-[#F1F5F9]">
              Something interrupted the app
            </h1>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Your local training log is untouched. Export a backup copy before resetting if needed.
            </p>
            {this.state.errorMessage && (
              <p className="rounded-lg border border-[#1E2530] bg-[#090B0E] px-3 py-2 text-xs font-mono text-[#94A3B8] break-words">
                {this.state.errorMessage}
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full min-h-[44px] rounded-xl bg-[#38BDF8] px-4 py-2.5 text-sm font-semibold text-[#090B0E] active:scale-[0.98] transition-transform"
            >
              Reload App
            </button>

            <button
              type="button"
              onClick={this.handleExportBackup}
              className="w-full min-h-[44px] rounded-xl border border-[#1E2530] bg-[#191F28] px-4 py-2.5 text-sm font-medium text-[#F1F5F9] active:scale-[0.98] transition-transform"
            >
              Export Backup JSON
            </button>

            {this.state.exportStatus && (
              <p className="text-xs text-[#22C55E] text-center">{this.state.exportStatus}</p>
            )}
          </div>

          <div className="pt-3 border-t border-[#1E2530]">
            {!this.state.confirmReset ? (
              <button
                type="button"
                onClick={this.handleResetRequest}
                className="w-full min-h-[44px] rounded-xl border border-[#1E2530] bg-transparent px-4 py-2.5 text-sm font-medium text-[#F97316] active:scale-[0.98] transition-transform"
              >
                Reset Local Data
              </button>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-[#94A3B8] text-center">
                  This clears <code className="font-mono text-[#F1F5F9]">{STORAGE_KEY}</code> on this device.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={this.handleCancelReset}
                    className="min-h-[44px] rounded-xl border border-[#1E2530] bg-[#191F28] px-3 py-2 text-sm font-medium text-[#F1F5F9]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={this.handleConfirmReset}
                    className="min-h-[44px] rounded-xl bg-[#F97316] px-3 py-2 text-sm font-semibold text-[#090B0E]"
                  >
                    Confirm Reset
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;

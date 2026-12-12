import React from 'react';
import { AlertTriangle, Download, RefreshCw } from 'lucide-react';
import { useDocumentStore } from '@/core/store/useDocumentStore';
import { packFfdArchive } from '@/engine/io/ffdCodec';
import { downloadBytes } from '@/engine/io/persistenceService';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Top-level Crash Guard (PRD > 99.5% crash-free & zero data loss):
 * Allows users to download an emergency `.ffd` backup of their in-memory document
 * even if an unexpected React render exception occurs.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error',
    };
  }

  handleEmergencyBackup = () => {
    try {
      const doc = useDocumentStore.getState().document;
      const bytes = packFfdArchive(doc);
      downloadBytes(bytes, `flowforge-emergency-backup.ffd`, 'application/zip');
    } catch {
      // ignore
    }
  };

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex h-screen w-screen items-center justify-center bg-app p-6 text-ink">
        <div className="w-full max-w-md space-y-4 rounded-dialog border border-border bg-panel p-6 shadow-dialog">
          <div className="flex items-center gap-2.5 text-danger">
            <AlertTriangle className="h-5 w-5" />
            <h1 className="text-base font-semibold">Terjadi Kesalahan Tampilan</h1>
          </div>
          <p className="text-xs leading-relaxed text-muted">
            FlowForge menangkap error tak terduga agar pekerjaan Anda tetap aman. Anda dapat mengunduh cadangan darurat <code>.ffd</code> lalu memulihkan tampilan.
          </p>
          <pre className="max-h-24 overflow-auto rounded-control bg-app p-2 font-mono text-[11px] text-muted">
            {this.state.errorMessage}
          </pre>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={this.handleEmergencyBackup}
              className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-control bg-primary text-xs font-medium text-white"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh Backup .ffd
            </button>
            <button
              type="button"
              onClick={this.handleRecover}
              className="flex h-8 items-center gap-1.5 rounded-control border border-border px-3 text-xs hover:bg-primary-soft"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Pulihkan
            </button>
          </div>
        </div>
      </div>
    );
  }
}

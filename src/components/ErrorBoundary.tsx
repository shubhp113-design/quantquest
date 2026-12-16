import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button, Panel } from '@/components/ui/Primitives';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected runtime error.' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-6">
          <Panel accent="rose" className="max-w-md w-full text-center">
            <div className="w-12 h-12 rounded-2xl bg-[var(--tone-rose-soft)] border border-[var(--tone-rose-border)] text-[var(--tone-rose)] flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="font-editorial text-xl font-medium text-[var(--text-primary)] mb-1.5">
              Something paused
            </h2>
            <p className="text-xs font-mono text-[var(--text-secondary)] mb-5 break-words">
              {this.state.message}
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.hash = '#/';
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Return to Overview
            </Button>
          </Panel>
        </div>
      );
    }

    return this.props.children;
  }
}

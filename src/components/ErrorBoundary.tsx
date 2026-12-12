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
    console.error('Terminal ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-6">
          <Panel accent="rose" className="max-w-md w-full text-center">
            <div className="w-12 h-12 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-100 mb-1">Module Interrupted</h2>
            <p className="text-xs font-mono text-slate-400 mb-5 break-words">{this.state.message}</p>
            <Button
              variant="secondary"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.hash = '#/';
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Return to Desk Overview
            </Button>
          </Panel>
        </div>
      );
    }

    return this.props.children;
  }
}

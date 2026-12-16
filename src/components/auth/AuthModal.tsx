import React, { useState } from 'react';
import { Lock, Mail, ArrowRight, X, Sparkles, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/Primitives';

interface AuthModalProps {
  blocking?: boolean;
}

export function AuthModal({ blocking = false }: AuthModalProps) {
  const { signIn, signUp, enterGuestMode, setAuthModalOpen } = useAuth();
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg('Enter both email and password.');
      return;
    }

    setBusy(true);
    try {
      if (isSignUp) {
        const res = await signUp(email.trim(), password);
        if (res.error) {
          setErrorMsg(res.error);
        } else if (res.needsConfirmation) {
          setSuccessMsg('Account created. Check your email to confirm, then sign in.');
          setIsSignUp(false);
        }
      } else {
        const res = await signIn(email.trim(), password);
        if (res.error) {
          setErrorMsg(res.error);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-md p-4">
      <div className="relative w-full max-w-md rounded-2xl glass-modal overflow-hidden">
        {!blocking && (
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            className="absolute top-4 right-4 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="p-6 sm:p-7">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent)] font-editorial text-lg font-semibold">
              Q
            </div>
            <div>
              <h2 className="font-editorial text-xl font-medium tracking-tight text-[var(--text-primary)]">
                QuantQuest
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {isSignUp ? 'Create an account for cloud sync' : 'Sign in to sync your progress'}
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-[var(--tone-rose-soft)] border border-[var(--tone-rose-border)] px-3.5 py-2.5 text-xs text-[var(--tone-rose)]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-[var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)] px-3.5 py-2.5 text-xs text-[var(--tone-emerald)]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="trader@desk.io"
                  className="glass-input w-full rounded-xl pl-10 pr-3.5 py-2.5 min-h-[44px] text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="password"
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="glass-input w-full rounded-xl pl-10 pr-3.5 py-2.5 min-h-[44px] text-sm"
                />
              </div>
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy ? 'Signing in...' : isSignUp ? 'Create account' : 'Sign in to Cloud Sync'}
              <ArrowRight className="w-4 h-4" />
            </Button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[var(--border-subtle)]" />
            <span className="text-xs text-[var(--text-muted)]">or</span>
            <div className="h-px flex-1 bg-[var(--border-subtle)]" />
          </div>

          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="w-full"
            onClick={enterGuestMode}
          >
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            Continue offline in Local Mode
          </Button>
          <p className="mt-2.5 text-center text-xs text-[var(--text-muted)] leading-relaxed">
            Practice offline with scores and streaks saved locally. Sign in anytime to sync.
          </p>

          <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] text-center">
            <button
              type="button"
              onClick={() => {
                setIsSignUp((v) => !v);
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer py-1 px-2"
            >
              {isSignUp ? 'Already have an account? Sign in' : 'Need a cloud account? Create one'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

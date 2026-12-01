import { Lock } from 'lucide-react';
import { useState } from 'react';
import { setStoredApiToken } from '../lib/api';

export function CloudAuthGate({ onSignedIn }: { onSignedIn: () => void }) {
  const [token, setToken] = useState('');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) return;
    setStoredApiToken(trimmed);
    onSignedIn();
  }

  return (
    <div
      data-testid="cloud-auth-gate"
      className="flex h-full w-full items-center justify-center bg-[var(--cd-canvas)] p-6 text-[var(--cd-text)]"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-6 space-y-4 shadow-sm"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--cd-cta-bg)] text-[var(--cd-cta-fg)]">
            <Lock className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-[16px] font-semibold">CommandDesk Cloud</h1>
            <p className="text-[12px] text-[var(--cd-muted)]">Enter your CommandDesk access token to connect.</p>
          </div>
        </div>
        <input
          type="password"
          data-testid="cloud-token-input"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Access token"
          className="w-full rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-3 py-2 text-[13px] outline-none"
        />
        <button type="submit" data-testid="cloud-token-submit" className="cd-btn-primary w-full justify-center">
          Connect
        </button>
      </form>
    </div>
  );
}

import { Fingerprint, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { classifyError, t } from '@/config/labels';
import { setStoredApiToken } from '../lib/api';
import {
  fetchPasskeyStatus,
  isPasskeySupported,
  loginWithPasskey,
  registerPasskey,
  type PasskeyStatus,
} from '../lib/passkey';

export function CloudAuthGate({ onSignedIn }: { onSignedIn: () => void }) {
  const [token, setToken] = useState('');
  const [status, setStatus] = useState<PasskeyStatus | null>(null);
  const [showTokenFallback, setShowTokenFallback] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const supported = isPasskeySupported();

  useEffect(() => {
    let active = true;
    fetchPasskeyStatus()
      .then((s) => {
        if (active) setStatus(s);
      })
      .catch(() => {
        if (active) setStatus(null);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handlePasskeyUnlock() {
    setBusy(true);
    setError(null);
    try {
      await loginWithPasskey();
      onSignedIn();
    } catch (err) {
      const classified = classifyError(err);
      setError(`[${classified.code}] ${err instanceof Error ? err.message : t.auth.errUnlock}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleEnrollPasskey(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      await registerPasskey(trimmed);
      onSignedIn();
    } catch (err) {
      const classified = classifyError(err);
      setError(`[${classified.code}] ${err instanceof Error ? err.message : t.auth.errEnroll}`);
    } finally {
      setBusy(false);
    }
  }

  function handleTokenSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) return;
    setStoredApiToken(trimmed);
    onSignedIn();
  }

  const enrolled = Boolean(status?.enrolled);

  return (
    <div
      data-testid="cloud-auth-gate"
      className="flex h-full w-full items-center justify-center bg-[var(--cd-canvas)] p-6 text-[var(--cd-text)]"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-6 space-y-4 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--cd-cta-bg)] text-[var(--cd-cta-fg)]">
            {supported ? <Fingerprint className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
          </div>
          <div>
            <h1 className="text-[16px] font-semibold">{t.auth.title}</h1>
            <p className="text-[12px] text-[var(--cd-muted)]">
              {enrolled ? t.auth.subEnrolled : t.auth.subEnroll}
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-500">
            {error}
          </div>
        )}

        {supported && enrolled && !showTokenFallback ? (
          <div className="space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePasskeyUnlock()}
              data-testid="cloud-passkey-login"
              className="cd-btn-primary w-full flex items-center justify-center gap-2"
            >
              <Fingerprint className="h-4 w-4 shrink-0" />
              {busy ? t.auth.unlockBusy : t.auth.unlockBtn}
            </button>
            <button
              type="button"
              onClick={() => setShowTokenFallback(true)}
              className="w-full text-center text-[11.5px] text-[var(--cd-muted)] hover:underline"
            >
              {t.auth.useToken}
            </button>
          </div>
        ) : supported && !enrolled && !showTokenFallback ? (
          <form onSubmit={(e) => void handleEnrollPasskey(e)} className="space-y-3">
            <input
              type="password"
              data-testid="cloud-token-input"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={t.auth.setupPlaceholder}
              className="w-full rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-3 py-2 text-[13px] outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              data-testid="cloud-token-submit"
              className="cd-btn-primary w-full flex items-center justify-center gap-2"
            >
              <Fingerprint className="h-4 w-4 shrink-0" />
              {busy ? t.auth.enrollBusy : t.auth.enrollBtn}
            </button>
            <button
              type="button"
              onClick={() => setShowTokenFallback(true)}
              className="w-full text-center text-[11.5px] text-[var(--cd-muted)] hover:underline"
            >
              {t.auth.tokenOnly}
            </button>
          </form>
        ) : (
          <form onSubmit={handleTokenSubmit} className="space-y-3">
            <input
              type="password"
              data-testid="cloud-token-input"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={t.auth.tokenPlaceholder}
              className="w-full rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-3 py-2 text-[13px] outline-none"
            />
            <button type="submit" data-testid="cloud-token-submit" className="cd-btn-primary w-full justify-center">
              {t.auth.tokenBtn}
            </button>
            {supported && (
              <button
                type="button"
                onClick={() => setShowTokenFallback(false)}
                className="w-full text-center text-[11.5px] text-[var(--cd-muted)] hover:underline"
              >
                {t.auth.backPasskey}
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

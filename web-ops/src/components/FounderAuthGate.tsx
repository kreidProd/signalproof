import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { setStoredOpsToken } from '../api';

interface Props {
  onAuthenticated: (token: string) => void;
}

export function FounderAuthGate({ onAuthenticated }: Props) {
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = token.trim();
    if (!cleaned) {
      setError('Enter your Founder Access Token or use Local Dev Mode.');
      return;
    }
    setStoredOpsToken(cleaned);
    onAuthenticated(cleaned);
  }

  function handleLocalDev() {
    setStoredOpsToken('local-dev');
    onAuthenticated('local-dev');
  }

  return (
    <div className="mx-auto mt-6 max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-xl">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
          <Lock className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-lg font-semibold text-white">Founder Access Required</h1>
          <p className="text-xs text-slate-400">SignalProof Command Center</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label htmlFor="founder-token" className="block text-xs font-medium uppercase tracking-wider text-slate-400">
            Founder Access Token
          </label>
          <input
            id="founder-token"
            type="password"
            aria-label="Founder Access Token"
            placeholder="sp_ops_..."
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              if (error) setError(null);
            }}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>
        {error && <p className="text-xs text-rose-400">{error}</p>}

        <button
          type="submit"
          className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500"
        >
          Unlock Command Center
        </button>
      </form>

      <div className="mt-3 border-t border-slate-800 pt-3">
        <button
          type="button"
          onClick={handleLocalDev}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          Use Local Dev Mode
        </button>
      </div>
    </div>
  );
}

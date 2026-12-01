import { useState } from 'react';
import { Activity, Globe, LogOut } from 'lucide-react';
import { clearStoredOpsToken, getStoredOpsToken } from './api';
import { FounderAuthGate } from './components/FounderAuthGate';
import { OpsPage } from './components/OpsPage';
import { PortalPage } from './components/PortalPage';

type Route = '/ops' | '/portal';

function resolveRoute(pathname: string): Route {
  return pathname.startsWith('/portal') ? '/portal' : '/ops';
}

export function App({ initialPath }: { initialPath?: string }) {
  const [route, setRoute] = useState<Route>(() =>
    resolveRoute(initialPath ?? window.location.pathname),
  );
  const [opsToken, setOpsToken] = useState<string>(() => getStoredOpsToken());

  function navigate(target: Route) {
    window.history.pushState({}, '', target);
    setRoute(target);
  }

  function handleSignOut() {
    clearStoredOpsToken();
    setOpsToken('');
  }

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <span className="text-sm font-semibold tracking-wide text-emerald-400">SIGNALPROOF</span>
          <div className="flex items-center gap-2">
            <nav className="hidden gap-2 md:flex">
              <button
                type="button"
                onClick={() => navigate('/ops')}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                  route === '/ops' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                /ops Command Center
              </button>
              <button
                type="button"
                onClick={() => navigate('/portal')}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                  route === '/portal' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                /portal Agency (15-Site)
              </button>
            </nav>
            {opsToken && (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 pb-24 sm:px-6 md:pb-8">
        {route === '/portal' ? (
          <PortalPage />
        ) : opsToken ? (
          <OpsPage />
        ) : (
          <FounderAuthGate onAuthenticated={setOpsToken} />
        )}
      </main>

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 border-t border-slate-800 bg-slate-950/95 backdrop-blur md:hidden"
      >
        <button
          type="button"
          onClick={() => navigate('/ops')}
          className={`flex flex-col items-center gap-1 py-2.5 text-xs font-medium ${
            route === '/ops' ? 'text-emerald-400' : 'text-slate-400'
          }`}
        >
          <Activity className="h-4 w-4" />
          Ops
        </button>
        <button
          type="button"
          onClick={() => navigate('/portal')}
          className={`flex flex-col items-center gap-1 py-2.5 text-xs font-medium ${
            route === '/portal' ? 'text-emerald-400' : 'text-slate-400'
          }`}
        >
          <Globe className="h-4 w-4" />
          Portal
        </button>
      </nav>
    </div>
  );
}

export default App;

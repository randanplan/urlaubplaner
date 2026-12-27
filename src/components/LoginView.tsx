import { useState, type FormEvent } from 'react';
import { CalendarDays, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import type { AppMode } from '../lib/apiClient';

interface LoginViewProps {
  mode: AppMode;
  onLogin: (email: string, password: string) => Promise<void>;
  onQuickDemoLogin: (employeeId: string) => Promise<void>;
}

export function LoginView({ mode, onLogin, onQuickDemoLogin }: LoginViewProps) {
  const [email, setEmail] = useState(mode === 'demo' ? 'admin@team-rlp.de' : '');
  const [password, setPassword] = useState(mode === 'demo' ? 'demo' : '');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onLogin(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuick = async (employeeId: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await onQuickDemoLogin(employeeId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo-Anmeldung fehlgeschlagen.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-blue-600 text-white shadow-lg shadow-blue-600/20 mb-4">
            <CalendarDays className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Urlaubsplanner
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Team-Abwesenheiten & Feiertage Rheinland-Pfalz (DE-RP)
          </p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8">
          {mode === 'demo' ? (
            <div className="mb-6 rounded-xl bg-amber-50 border border-amber-200 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-800 mb-2">
                Demo-Modus aktiv (ohne Live-Datenbank)
              </p>
              <p className="text-xs text-amber-900/80 mb-3">
                Teste die App direkt per 1-Klick. Änderungen werden lokal in deinem Browser
                gespeichert.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleQuick('emp-admin-1')}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Admin testen
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleQuick('emp-2')}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white text-slate-800 border border-slate-300 text-xs font-medium hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
                >
                  <UserCheck className="w-4 h-4" />
                  Mitarbeiter testen
                </button>
              </div>
            </div>
          ) : (
            <div className="mb-6 flex items-center justify-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              Live-Datenbank aktiv · Neon Postgres (fra1)
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                E-Mail-Adresse
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@firma.de"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Passwort
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
              {mode === 'demo' && (
                <p className="text-xs text-slate-500 mt-1">
                  Demo-Passwort: <code className="bg-slate-100 px-1 rounded">demo</code>
                </p>
              )}
            </div>

            {error && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-blue-600 text-white py-2.5 px-4 text-sm font-semibold hover:bg-blue-700 transition cursor-pointer disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              {submitting ? 'Wird angemeldet…' : 'Anmelden'}
            </button>
          </form>
        </div>

        <p className="text-center text-xs text-slate-500 mt-6">
          Gehostet auf Vercel (Region Frankfurt <code className="text-slate-600">fra1</code>)
        </p>
      </div>
    </div>
  );
}

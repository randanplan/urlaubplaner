import { useState, type FormEvent } from 'react';
import { Lock, Mail, ShieldCheck, UserCheck } from 'lucide-react';
import type { AppMode } from '../lib/apiClient';
import { DachserLogo } from './DachserBrand';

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
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F4F6F9]">
      {/* Left Branding Panel */}
      <div className="relative lg:w-[45%] bg-gradient-to-br from-[#003B7A] via-[#003B7A] to-[#004B9B] text-white flex flex-col justify-between p-8 sm:p-12 lg:p-14 overflow-hidden">
        {/* Subtle geometric logistics network background */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 400"
          className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-64 opacity-25"
          fill="none"
        >
          <g stroke="#60ACE3" strokeWidth="1.2">
            <line x1="20" y1="360" x2="140" y2="270" />
            <line x1="140" y1="270" x2="290" y2="320" />
            <line x1="290" y1="320" x2="430" y2="220" />
            <line x1="430" y1="220" x2="580" y2="280" />
            <line x1="140" y1="270" x2="210" y2="180" />
            <line x1="210" y1="180" x2="360" y2="200" />
            <line x1="360" y1="200" x2="430" y2="220" />
            <line x1="290" y1="320" x2="360" y2="200" />
            <line x1="430" y1="220" x2="520" y2="130" />
            <line x1="210" y1="180" x2="90" y2="210" />
          </g>
          <g fill="#60ACE3">
            <circle cx="20" cy="360" r="3" />
            <circle cx="140" cy="270" r="4.5" />
            <circle cx="290" cy="320" r="4" />
            <circle cx="430" cy="220" r="5" />
            <circle cx="580" cy="280" r="3.5" />
            <circle cx="210" cy="180" r="3.5" />
            <circle cx="360" cy="200" r="3" />
            <circle cx="520" cy="130" r="3.5" />
            <circle cx="90" cy="210" r="2.5" />
          </g>
        </svg>

        <div className="relative z-10 max-w-md lg:my-auto py-4 lg:py-0">
          <DachserLogo size="lg" />

          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white mt-8">
            Urlaubsplanner
          </h1>
          <p className="text-sm sm:text-base text-blue-100/90 mt-2">
            Niederlassung Koblenz · Rheinland-Pfalz (DE-RP)
          </p>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-7 text-xs text-blue-100/80">
            <span className="inline-flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#FBBA00]" />
              Service Ausgang
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#60ACE3]" />
              Service Eingang
            </span>
          </div>
        </div>

        <div className="relative z-10 hidden lg:block text-xs text-blue-200/70">
          Abwesenheits- &amp; Feiertagsplanung · Region Frankfurt (fra1)
        </div>

        {/* Bottom 4px DACHSER yellow accent bar */}
        <div className="absolute inset-x-0 bottom-0 h-1 bg-[#FBBA00]" />
      </div>

      {/* Right Login Card Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 bg-[#F4F6F9]">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-[#DDE3EC] p-6 sm:p-8">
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
                  className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#003B7A] text-white text-xs font-medium hover:bg-[#004B9B] transition cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Admin testen
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleQuick('emp-2')}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white text-[#222222] border border-[#DDE3EC] text-xs font-medium hover:bg-[#F4F6F9] transition cursor-pointer disabled:opacity-50"
                >
                  <UserCheck className="w-4 h-4" />
                  Mitarbeiter testen
                </button>
              </div>
            </div>
          ) : (
            <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-medium text-emerald-800">
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              Live-Datenbank aktiv · Neon Postgres
            </div>
          )}

          <div className="mb-6">
            <h2 className="text-2xl font-bold text-[#222222]">Anmelden</h2>
            <p className="text-sm text-slate-500 mt-1">
              Geben Sie Ihre Zugangsdaten ein, um fortzufahren.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-sm font-medium text-[#222222] mb-1.5"
              >
                E-Mail-Adresse
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@dachser.com"
                  className="w-full rounded-lg border border-[#DDE3EC] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#222222] focus:outline-none focus:ring-2 focus:ring-[#004B9B]/25 focus:border-[#004B9B]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-[#222222] mb-1.5"
              >
                Passwort
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-[#DDE3EC] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#222222] focus:outline-none focus:ring-2 focus:ring-[#004B9B]/25 focus:border-[#004B9B]"
                />
              </div>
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
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#004B9B] hover:bg-[#003B7A] border-l-4 border-[#FBBA00] text-white py-2.5 px-4 text-sm font-semibold transition cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Wird angemeldet…' : 'Anmelden'}
            </button>
          </form>

          <p className="text-center text-xs text-slate-400 mt-6 pt-4 border-t border-[#DDE3EC]">
            DACHSER SE · Niederlassung Koblenz · Gehostet auf Vercel (<code className="text-slate-500">fra1</code>)
          </p>
        </div>
      </div>
    </div>
  );
}

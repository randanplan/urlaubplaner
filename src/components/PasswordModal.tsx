import { useId, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { PASSWORD_MIN_LENGTH, validateNewPassword } from '../../shared/authPolicy';
import type { Employee } from '../../shared/types';
import type { AppMode } from '../lib/apiClient';
import { ModalOverlay } from './ModalOverlay';

interface PasswordModalProps {
  mode: AppMode;
  currentUser: Employee;
  onClose: () => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

export function PasswordModal({
  mode,
  currentUser,
  onClose,
  onChangePassword,
}: PasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentPassword) {
      setError('Bitte gib dein aktuelles Passwort ein.');
      return;
    }

    const validation = validateNewPassword(newPassword, currentPassword);
    if (!validation.valid) {
      setError(validation.error ?? 'Ungültiges Passwort.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Die beiden neuen Passwörter stimmen nicht überein.');
      return;
    }

    setSubmitting(true);
    try {
      await onChangePassword(currentPassword, newPassword);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passwort konnte nicht geändert werden.');
    } finally {
      setSubmitting(false);
    }
  };

  const titleId = useId();
  const currentPwId = useId();
  const newPwId = useId();
  const confirmPwId = useId();

  return (
    <ModalOverlay
      onClose={onClose}
      labelledBy={titleId}
      backdropClassName="bg-slate-900/50"
      panelClassName="w-full max-w-md bg-white rounded-2xl border border-[#DDE3EC] shadow-xl overflow-hidden"
    >
        <div className="bg-[#003B7A] text-white px-5 py-4 flex items-center justify-between border-b-2 border-[#FBBA00]">
          <div className="flex items-center gap-2.5 min-w-0">
            <KeyRound className="w-5 h-5 text-[#FBBA00] shrink-0" />
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-bold truncate">
                Passwort ändern
              </h2>
              <p className="text-[11px] text-blue-100/80 truncate">{currentUser.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="p-1.5 rounded-lg text-blue-100 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {currentUser.mustChangePassword && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
              Dein Passwort wurde durch einen Administrator zurückgesetzt. Bitte vergib jetzt ein
              persönliches Passwort.
            </div>
          )}

          {mode === 'demo' && (
            <div className="rounded-xl bg-slate-50 border border-[#DDE3EC] px-3.5 py-2 text-xs text-slate-600">
              Demo-Modus: Das aktuelle Passwort lautet <code className="font-semibold">demo</code>.
            </div>
          )}

          <div>
            <label
              htmlFor={currentPwId}
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Aktuelles Passwort
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id={currentPwId}
                data-autofocus
                type={showPasswords ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-slate-300 pl-9 pr-10 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#004B9B]/30 focus:border-[#004B9B]"
              />
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                aria-label={showPasswords ? 'Passwörter verbergen' : 'Passwörter anzeigen'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor={newPwId}
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Neues Passwort (mind. {PASSWORD_MIN_LENGTH} Zeichen)
            </label>
            <input
              id={newPwId}
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={PASSWORD_MIN_LENGTH}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mindestens 8 Zeichen"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#004B9B]/30 focus:border-[#004B9B]"
            />
          </div>

          <div>
            <label
              htmlFor={confirmPwId}
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Neues Passwort bestätigen
            </label>
            <input
              id={confirmPwId}
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={PASSWORD_MIN_LENGTH}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Neues Passwort wiederholen"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#004B9B]/30 focus:border-[#004B9B]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] transition cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {submitting ? 'Speichere…' : 'Passwort speichern'}
            </button>
          </div>
        </form>
    </ModalOverlay>
  );
}

import { useMemo, useState } from 'react';
import { ArrowLeftRight, Check, CheckCircle2, Clock, X, XCircle } from 'lucide-react';
import { ModalOverlay } from './ModalOverlay';
import type {
  Employee,
  ShiftAssignment,
  ShiftSwapRequest,
  ShiftTemplate,
} from '../../shared/types';
import { formatDateDe } from '../lib/format';

interface ShiftSwapModalProps {
  employees: Employee[];
  templates: ShiftTemplate[];
  assignments: ShiftAssignment[];
  swapRequests: ShiftSwapRequest[];
  currentUser: Employee;
  prefillDate?: string;
  onClose: () => void;
  onCreateSwap: (input: {
    targetEmployeeId: string;
    requesterDate: string;
    targetDate: string;
    note?: string;
  }) => Promise<void>;
  onRespondSwap: (
    id: string,
    action: 'colleague_approve' | 'colleague_reject' | 'cancel' | 'admin_approve' | 'admin_reject',
    adminNote?: string,
  ) => Promise<void>;
}

const SWAP_STATUS_BADGE: Record<
  ShiftSwapRequest['status'],
  { label: string; className: string }
> = {
  pending_colleague: {
    label: 'Wartet auf Kollege / Admin',
    className: 'bg-amber-50 text-amber-800 border border-amber-200',
  },
  colleague_approved: {
    label: 'Kollege zugestimmt · Wartet auf Admin',
    className: 'bg-blue-50 text-[#004B9B] border border-blue-200',
  },
  approved: {
    label: 'Freigegeben & getauscht',
    className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  rejected: {
    label: 'Abgelehnt',
    className: 'bg-rose-50 text-rose-700 border border-rose-200',
  },
  cancelled: {
    label: 'Storniert',
    className: 'bg-slate-100 text-slate-600 border border-slate-200',
  },
};

export function ShiftSwapModal({
  employees,
  templates,
  assignments,
  swapRequests,
  currentUser,
  prefillDate,
  onClose,
  onCreateSwap,
  onRespondSwap,
}: ShiftSwapModalProps) {
  const isAdmin = currentUser.role === 'admin';
  const [tab, setTab] = useState<'list' | 'new'>(prefillDate ? 'new' : 'list');
  const [requesterDate, setRequesterDate] = useState<string>(prefillDate ?? '');
  const [targetEmployeeId, setTargetEmployeeId] = useState<string>('');
  const [targetDate, setTargetDate] = useState<string>(prefillDate ?? '');
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const templateMap = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);

  const describeShift = (empId: string, date: string): string => {
    const a = assignments.find((x) => x.employeeId === empId && x.date === date);
    if (!a) return 'Keine Schicht';
    if (a.templateId) {
      const tpl = templateMap.get(a.templateId);
      return tpl ? `${tpl.shortCode} (${tpl.startTime}–${tpl.endTime})` : a.templateId;
    }
    return `${a.customLabel || 'IND'} (${a.customStartTime}–${a.customEndTime})`;
  };

  const ownAssignments = useMemo(
    () =>
      assignments
        .filter((a) => a.employeeId === currentUser.id)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [assignments, currentUser.id],
  );

  const colleagues = useMemo(
    () => employees.filter((e) => e.isActive && e.id !== currentUser.id),
    [employees, currentUser.id],
  );

  const targetAssignments = useMemo(
    () =>
      assignments
        .filter((a) => a.employeeId === targetEmployeeId)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [assignments, targetEmployeeId],
  );

  const visibleSwaps = useMemo(() => {
    if (isAdmin) return swapRequests;
    return swapRequests.filter(
      (s) => s.requesterId === currentUser.id || s.targetEmployeeId === currentUser.id,
    );
  }, [swapRequests, isAdmin, currentUser.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!requesterDate || !targetEmployeeId || !targetDate) {
      setError('Bitte eigene Schicht, Tauschpartner und dessen Schichttag auswählen.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateSwap({
        requesterDate,
        targetEmployeeId,
        targetDate,
        note: note.trim() || undefined,
      });
      setNote('');
      setTab('list');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Schichttausch konnte nicht angefragt werden.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (
    id: string,
    action: 'colleague_approve' | 'colleague_reject' | 'cancel' | 'admin_approve' | 'admin_reject',
  ) => {
    setError(null);
    setSubmitting(true);
    try {
      await onRespondSwap(id, action);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Aktion fehlgeschlagen.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalOverlay
      onClose={onClose}
      labelledBy="shift-swap-modal-title"
      panelClassName="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl border border-[#DDE3EC] bg-white shadow-xl"
    >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DDE3EC] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EBF2FA] text-[#004B9B]">
              <ArrowLeftRight className="h-4 w-4" />
            </div>
            <div>
              <h3 id="shift-swap-modal-title" className="text-base font-bold text-[#003B7A]">Schichttausch</h3>
              <p className="text-xs text-slate-500">
                Kollege kann zustimmen · Admin kann jederzeit direkt freigeben
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-[#DDE3EC] bg-slate-50 px-5 py-2.5">
          <button
            type="button"
            onClick={() => setTab('list')}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === 'list'
                ? 'bg-[#003B7A] text-white'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            Anfragen ({visibleSwaps.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('new')}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === 'new'
                ? 'bg-[#003B7A] text-white'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            + Neuen Tausch anfragen
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {error}
            </div>
          )}

          {tab === 'list' ? (
            visibleSwaps.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DDE3EC] py-10 text-center text-sm text-slate-500">
                Aktuell gibt es keine Schichttausch-Anfragen.
              </div>
            ) : (
              <div className="space-y-3">
                {visibleSwaps.map((swap) => {
                  const reqEmp = employeeMap.get(swap.requesterId);
                  const tgtEmp = employeeMap.get(swap.targetEmployeeId);
                  const isOpen =
                    swap.status === 'pending_colleague' || swap.status === 'colleague_approved';
                  const canColleagueRespond =
                    swap.status === 'pending_colleague' && swap.targetEmployeeId === currentUser.id;
                  const canCancel = isOpen && swap.requesterId === currentUser.id;
                  const badge = SWAP_STATUS_BADGE[swap.status];

                  return (
                    <div
                      key={swap.id}
                      className="rounded-xl border border-[#DDE3EC] bg-white p-4 shadow-2xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="text-sm font-bold text-slate-900">
                            {reqEmp?.name ?? 'Mitarbeiter'} ↔ {tgtEmp?.name ?? 'Kollege'}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-medium">
                              <Clock className="h-3 w-3" />
                              {formatDateDe(swap.requesterDate)}: {describeShift(swap.requesterId, swap.requesterDate)}
                            </span>
                            <span>↔</span>
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-medium">
                              <Clock className="h-3 w-3" />
                              {formatDateDe(swap.targetDate)}: {describeShift(swap.targetEmployeeId, swap.targetDate)}
                            </span>
                          </div>
                          {swap.note && (
                            <p className="text-xs text-slate-500">Notiz: „{swap.note}“</p>
                          )}
                        </div>
                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>

                      {isOpen && (
                        <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-[#DDE3EC]/70 pt-3">
                          {canColleagueRespond && (
                            <>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleAction(swap.id, 'colleague_approve')}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Als Kollege zustimmen
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleAction(swap.id, 'colleague_reject')}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Ablehnen
                              </button>
                            </>
                          )}

                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleAction(swap.id, 'admin_approve')}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#004B9B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#003B7A]"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {swap.status === 'colleague_approved'
                                  ? 'Freigeben & tauschen'
                                  : 'Direkt freigeben (Admin)'}
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleAction(swap.id, 'admin_reject')}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                Ablehnen
                              </button>
                            </>
                          )}

                          {canCancel && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleAction(swap.id, 'cancel')}
                              className="rounded-lg border border-[#DDE3EC] px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              Stornieren
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* New Swap Form */
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Deine eigene geplante Schicht
                </label>
                <select
                  required
                  value={requesterDate}
                  onChange={(e) => {
                    setRequesterDate(e.target.value);
                    if (!targetDate) setTargetDate(e.target.value);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Bitte Tag wählen…</option>
                  {ownAssignments.map((a) => (
                    <option key={a.id} value={a.date}>
                      {formatDateDe(a.date)} – {describeShift(currentUser.id, a.date)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Tauschpartner (Kollege)
                  </label>
                  <select
                    required
                    value={targetEmployeeId}
                    onChange={(e) => setTargetEmployeeId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Kollegen wählen…</option>
                    {colleagues.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.department})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Schichttag des Kollegen
                  </label>
                  <select
                    required
                    disabled={!targetEmployeeId}
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
                  >
                    <option value="">Tag wählen…</option>
                    {targetAssignments.map((a) => (
                      <option key={a.id} value={a.date}>
                        {formatDateDe(a.date)} – {describeShift(targetEmployeeId, a.date)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Begründung / Hinweis (optional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="z. B. Bereits mündlich mit Kollege abgesprochen"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTab('list')}
                  className="rounded-xl border border-[#DDE3EC] px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-[#004B9B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#003B7A] disabled:opacity-50"
                >
                  {submitting ? 'Wird gesendet…' : 'Tausch anfragen'}
                </button>
              </div>
            </form>
          )}
        </div>
    </ModalOverlay>
  );
}

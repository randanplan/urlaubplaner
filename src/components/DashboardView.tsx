import { Fragment, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CalendarCheck2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  History,
  Layers,
  Pencil,
  Search,
  Settings,
  Sparkles,
  Trash2,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { buildAbsenceHistory, mergeAuditTimeline } from '../../shared/history';
import {
  calculateVacationBalance,
  evaluateConflicts,
  getGermanHolidays,
  getIsoWeekday,
} from '../../shared/holidays';
import { formatShiftLabelForEmail } from '../../shared/shifts';
import {
  ABSENCE_TYPE_META,
  type Absence,
  type AbsenceStatus,
  type AuditLogEntry,
  type Employee,
  type HistoryAction,
  type HistoryCategory,
  type ShiftPlanData,
  type Team,
  type TeamSettings,
} from '../../shared/types';
import {
  ABSENCE_BADGE_STYLES,
  STATUS_META,
  formatDateDe,
  formatDateRangeDe,
  formatDateTimeDe,
  formatDaysDe,
  getStateName,
} from '../lib/format';
import { ConflictWarningsList } from './ConflictWarningsList';
import { MyWeekShiftsCard } from './MyWeekShiftsCard';

interface DashboardViewProps {
  currentUser: Employee;
  teams: Team[];
  employees: Employee[];
  absences: Absence[];
  auditLogs: AuditLogEntry[];
  settings: TeamSettings;
  shifts: ShiftPlanData;
  sectionTab?: 'requests' | 'history';
  onSectionTabChange?: (tab: 'requests' | 'history') => void;
  onOpenShiftPlan: () => void;
  onOpenAbsenceDetail: (absence: Absence, startInEdit?: boolean) => void;
  onDecideAbsence: (id: string, action: 'approve' | 'reject' | 'cancel') => Promise<void>;
  onRespondShiftSwap: (
    id: string,
    action: 'colleague_approve' | 'colleague_reject' | 'cancel' | 'admin_approve' | 'admin_reject',
  ) => Promise<void>;
}

const ACTION_BADGE_META: Record<HistoryAction, { label: string; className: string }> = {
  absence_created: {
    label: 'Antrag gestellt',
    className: 'bg-blue-50 text-blue-700 border border-blue-200',
  },
  absence_updated: {
    label: 'Antrag geändert',
    className: 'bg-sky-50 text-sky-700 border border-sky-200',
  },
  absence_approved: {
    label: 'Genehmigt',
    className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  absence_rejected: {
    label: 'Abgelehnt',
    className: 'bg-rose-50 text-rose-700 border border-rose-200',
  },
  absence_cancelled: {
    label: 'Storniert',
    className: 'bg-slate-100 text-slate-700 border border-slate-200',
  },
  employee_created: {
    label: 'Mitarbeiter angelegt',
    className: 'bg-violet-50 text-violet-700 border border-violet-200',
  },
  employee_updated: {
    label: 'Kontingent / Daten geändert',
    className: 'bg-amber-50 text-amber-800 border border-amber-200',
  },
  employee_deleted: {
    label: 'Mitarbeiter entfernt',
    className: 'bg-rose-50 text-rose-700 border border-rose-200',
  },
  team_created: {
    label: 'Team erstellt',
    className: 'bg-cyan-50 text-cyan-800 border border-cyan-200',
  },
  team_updated: {
    label: 'Team bearbeitet',
    className: 'bg-sky-50 text-sky-800 border border-sky-200',
  },
  team_deleted: {
    label: 'Team gelöscht',
    className: 'bg-rose-50 text-rose-700 border border-rose-200',
  },
  settings_updated: {
    label: 'Einstellungen geändert',
    className: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
  },
  shift_template_updated: {
    label: 'Schichttyp geändert',
    className: 'bg-teal-50 text-teal-800 border border-teal-200',
  },
  shift_group_updated: {
    label: 'Backoffice-Gruppe geändert',
    className: 'bg-teal-50 text-teal-800 border border-teal-200',
  },
  shift_assigned: {
    label: 'Schicht geplant',
    className: 'bg-blue-50 text-blue-800 border border-blue-200',
  },
  shift_rotation_applied: {
    label: 'Rotation ausgerollt',
    className: 'bg-indigo-50 text-indigo-800 border border-indigo-200',
  },
  shift_swap_requested: {
    label: 'Schichttausch angefragt',
    className: 'bg-amber-50 text-amber-800 border border-amber-200',
  },
  shift_swap_approved: {
    label: 'Schichttausch freigegeben',
    className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  shift_swap_rejected: {
    label: 'Schichttausch abgelehnt',
    className: 'bg-rose-50 text-rose-700 border border-rose-200',
  },
};

export function DashboardView({
  currentUser,
  teams,
  employees,
  absences,
  auditLogs,
  settings,
  shifts,
  sectionTab: controlledSectionTab,
  onSectionTabChange,
  onOpenShiftPlan,
  onOpenAbsenceDetail,
  onDecideAbsence,
  onRespondShiftSwap,
}: DashboardViewProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const currentYear = Number(todayIso.slice(0, 4));
  const balance = calculateVacationBalance(currentUser, absences, currentYear, settings);

  const [internalSectionTab, setInternalSectionTab] = useState<'requests' | 'history'>('requests');
  const sectionTab = controlledSectionTab ?? internalSectionTab;
  const setSectionTab = (next: 'requests' | 'history') => {
    setInternalSectionTab(next);
    onSectionTabChange?.(next);
  };
  const [statusFilter, setStatusFilter] = useState<AbsenceStatus | 'all'>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [requestsScope, setRequestsScope] = useState<'mine' | 'team'>('mine');
  const [expandedAbsenceId, setExpandedAbsenceId] = useState<string | null>(null);

  const [historyCategory, setHistoryCategory] = useState<HistoryCategory | 'all'>('all');
  const [historyScope, setHistoryScope] = useState<'team' | 'mine'>(
    currentUser.role === 'admin' ? 'team' : 'mine',
  );
  const [historySearch, setHistorySearch] = useState('');

  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const [swapBusyId, setSwapBusyId] = useState<string | null>(null);
  const [swapActionError, setSwapActionError] = useState<{ id: string; message: string } | null>(
    null,
  );
  const swapTemplateMap = useMemo(
    () => new Map(shifts.templates.map((t) => [t.id, t])),
    [shifts.templates],
  );
  const describeSwapShift = (employeeId: string, date: string): string => {
    const assignment = shifts.assignments.find(
      (a) => a.employeeId === employeeId && a.date === date,
    );
    return assignment
      ? formatShiftLabelForEmail(assignment, swapTemplateMap)
      : 'Keine Schicht geplant';
  };
  const incomingColleagueSwaps = useMemo(
    () =>
      shifts.swapRequests
        .filter((s) => s.targetEmployeeId === currentUser.id && s.status === 'pending_colleague')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [shifts.swapRequests, currentUser.id],
  );
  const openAdminSwaps = useMemo(
    () =>
      shifts.swapRequests
        .filter((s) => s.status === 'pending_colleague' || s.status === 'colleague_approved')
        .sort((a, b) => {
          const rank = (s: typeof a) => (s.status === 'colleague_approved' ? 0 : 1);
          return rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt);
        }),
    [shifts.swapRequests],
  );
  const handleSwapAction = async (
    id: string,
    action: 'colleague_approve' | 'colleague_reject' | 'admin_approve' | 'admin_reject',
  ) => {
    setSwapBusyId(id);
    setSwapActionError(null);
    try {
      await onRespondShiftSwap(id, action);
    } catch (err) {
      setSwapActionError({
        id,
        message: err instanceof Error ? err.message : 'Aktion konnte nicht ausgeführt werden.',
      });
    } finally {
      setSwapBusyId(null);
    }
  };

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const a of absences) {
      years.add(a.startDate.slice(0, 4));
      years.add(a.endDate.slice(0, 4));
    }
    return [...years].sort((a, b) => b.localeCompare(a));
  }, [absences]);

  const scopedAbsences = useMemo(() => {
    const base =
      currentUser.role === 'admin' && requestsScope === 'team'
        ? absences
        : absences.filter((a) => a.employeeId === currentUser.id);
    return base
      .filter((a) => {
        if (statusFilter !== 'all' && a.status !== statusFilter) return false;
        if (yearFilter !== 'all') {
          if (!a.startDate.startsWith(yearFilter) && !a.endDate.startsWith(yearFilter)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  }, [absences, currentUser.id, currentUser.role, requestsScope, statusFilter, yearFilter]);

  const fullTimeline = useMemo(
    () => mergeAuditTimeline(absences, auditLogs, employees),
    [absences, auditLogs, employees],
  );

  const visibleTimeline = useMemo(() => {
    const effectiveScope = currentUser.role === 'admin' ? historyScope : 'mine';
    const q = historySearch.trim().toLowerCase();

    return fullTimeline.filter((entry) => {
      if (effectiveScope === 'mine') {
        const isOwnTarget = entry.targetEmployeeId === currentUser.id;
        const isOwnActor = entry.actorId === currentUser.id;
        const isGlobalSetting = entry.category === 'settings';
        if (!isOwnTarget && !isOwnActor && !isGlobalSetting) return false;
      }

      if (historyCategory !== 'all' && entry.category !== historyCategory) return false;

      if (q) {
        const haystack = [
          entry.summary,
          entry.actorName,
          entry.targetEmployeeName ?? '',
          entry.note ?? '',
          entry.details.join(' '),
          formatDateTimeDe(entry.timestamp),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [fullTimeline, currentUser.id, currentUser.role, historyScope, historyCategory, historySearch]);

  const pendingApprovals =
    currentUser.role === 'admin'
      ? absences
          .filter((a) => a.status === 'pending')
          .sort((a, b) => a.startDate.localeCompare(b.startDate))
      : [];

  const upcomingHolidays = [
    ...getGermanHolidays(currentYear, settings.defaultState),
    ...getGermanHolidays(currentYear + 1, settings.defaultState),
  ]
    .filter((h) => h.date >= todayIso)
    .slice(0, 6);

  const ownAbsenceCount = absences.filter((a) => a.employeeId === currentUser.id).length;

  const todayTeamPresence = useMemo(() => {
    const todayDow = getIsoWeekday(todayIso);
    const defaultTeamId = teams[0]?.id;
    const activeCountableAbsences = absences.filter(
      (a) =>
        (a.status === 'approved' || a.status === 'pending') &&
        a.type !== 'remote' &&
        a.startDate <= todayIso &&
        todayIso <= a.endDate,
    );

    return teams.map((team) => {
      const members = employees.filter(
        (e) => e.isActive && (e.teamId ?? defaultTeamId) === team.id,
      );
      const scheduled = members.filter((e) => e.workingDays.includes(todayDow));
      const basePool = scheduled.length > 0 ? scheduled : members;
      const absentCount = basePool.filter((e) =>
        activeCountableAbsences.some((a) => a.employeeId === e.id),
      ).length;
      const presentCount = Math.max(0, basePool.length - absentCount);
      return {
        team,
        total: basePool.length,
        present: presentCount,
      };
    });
  }, [teams, employees, absences, todayIso]);

  const usedPercent = Math.max(
    0,
    Math.min(
      100,
      balance.totalAllowance > 0
        ? ((balance.usedDays + balance.pendingDays) / balance.totalAllowance) * 100
        : 0,
    ),
  );

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="bg-white rounded-2xl border border-[#DDE3EC] px-5 py-4 shadow-xs">
        <h2 className="text-xl font-bold text-[#222222]">
          Hallo, {currentUser.name.split(' ')[0]}
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Dein Urlaubskonto {currentYear} · Niederlassung Koblenz · Feiertage:{' '}
          <span className="font-semibold text-[#003B7A]">
            {getStateName(settings.defaultState)} ({settings.defaultState})
          </span>
        </p>
      </div>

      {/* Vacation KPI Cards (Variante A content + DACHSER top accent bars) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#DDE3EC] border-t-4 border-t-[#003B7A] p-5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Gesamtanspruch {currentYear}</div>
          <div className="text-2xl font-bold text-[#222222] mt-1">
            {formatDaysDe(balance.totalAllowance)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {balance.annualAllowance} regulär + {balance.carryoverDays} Resturlaub
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#DDE3EC] border-t-4 border-t-[#004B9B] p-5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Genehmigt</div>
          <div className="text-2xl font-bold text-[#004B9B] mt-1">
            {formatDaysDe(balance.usedDays)}
          </div>
          <div className="text-xs text-slate-500 mt-1">Nur Erholungsurlaub abgezogen</div>
        </div>

        <div className="bg-white rounded-2xl border border-[#DDE3EC] border-t-4 border-t-[#FBBA00] p-5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Ausstehend</div>
          <div className="text-2xl font-bold text-[#B45309] mt-1">
            {formatDaysDe(balance.pendingDays)}
          </div>
          <div className="text-xs text-slate-500 mt-1">Wartet auf Freigabe</div>
        </div>

        <div className="bg-white rounded-2xl border border-[#DDE3EC] border-t-4 border-t-[#60ACE3] p-5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Noch verfügbar</div>
          <div className="text-2xl font-bold text-[#003B7A] mt-1">
            {formatDaysDe(balance.remainingDays)}
          </div>
          <div className="w-full h-1.5 bg-slate-100 rounded-full mt-2 overflow-hidden">
            <div
              className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
              style={{
                width: `${usedPercent}%`,
                background: 'linear-gradient(90deg, #004B9B 0%, #FBBA00 100%)',
              }}
            />
          </div>
        </div>
      </div>

      {/* My Shifts This Week (KW) */}
      <MyWeekShiftsCard
        currentUser={currentUser}
        shifts={shifts}
        absences={absences}
        settings={settings}
        onOpenShiftPlan={onOpenShiftPlan}
      />

      {/* Incoming shift swap requests for current user */}
      {incomingColleagueSwaps.length > 0 && (
        <section className="bg-white rounded-2xl border border-[#DDE3EC] border-l-4 border-l-[#FBBA00] shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-[#B45309]" />
            <h3 className="font-semibold text-[#222222]">
              Offene Schichttausch-Anfragen an mich ({incomingColleagueSwaps.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {incomingColleagueSwaps.map((swap) => {
              const requester = employeeMap.get(swap.requesterId);
              const busy = swapBusyId === swap.id;
              return (
                <div key={swap.id} className="p-5 flex flex-col lg:flex-row lg:items-center gap-4">
                  <div className="flex-1 space-y-1.5">
                    <div className="font-semibold text-slate-900">
                      {requester?.name ?? 'Unbekannt'} möchte Schichten mit dir tauschen
                    </div>
                    <div className="text-xs text-slate-600 space-y-0.5">
                      <div>
                        Du übernimmst am {formatDateDe(swap.requesterDate)}:{' '}
                        <strong className="text-slate-800">
                          {describeSwapShift(swap.requesterId, swap.requesterDate)}
                        </strong>
                      </div>
                      <div>
                        Du gibst ab am {formatDateDe(swap.targetDate)}:{' '}
                        <strong className="text-slate-800">
                          {describeSwapShift(swap.targetEmployeeId, swap.targetDate)}
                        </strong>
                      </div>
                      {swap.note && <div>Notiz: „{swap.note}“</div>}
                    </div>
                    {swapActionError?.id === swap.id && (
                      <div role="alert" className="text-xs font-medium text-rose-700">
                        {swapActionError.message}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSwapAction(swap.id, 'colleague_approve')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-4 h-4" />
                      Zustimmen
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSwapAction(swap.id, 'colleague_reject')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-4 h-4" />
                      Ablehnen
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Admin 1-Click Approval Queue */}
      {currentUser.role === 'admin' &&
        (pendingApprovals.length === 0 ? (
          <div className="bg-emerald-50/80 rounded-xl border border-emerald-200/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
            <div className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>
                <strong>Keine offenen Freigaben</strong> – alle Anträge sind aktuell bearbeitet.
              </span>
            </div>
            <span className="text-[11px] font-semibold text-emerald-700 bg-white/80 border border-emerald-200 px-2 py-0.5 rounded-full">
              0 ausstehend
            </span>
          </div>
        ) : (
          <section className="bg-white rounded-2xl border border-[#DDE3EC] border-l-4 border-l-[#FBBA00] shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#B45309]" />
                <h3 className="font-semibold text-[#222222]">
                  Offene Freigaben ({pendingApprovals.length})
                </h3>
              </div>
              <span className="text-xs text-slate-500">1-Klick-Entscheidung durch Admin</span>
            </div>

            <div className="divide-y divide-slate-100">
              {pendingApprovals.map((absence) => {
                const emp = employeeMap.get(absence.employeeId);
                const empTeam = emp?.teamId ? teamMap.get(emp.teamId) : undefined;
                const sub = absence.substituteEmployeeId
                  ? employeeMap.get(absence.substituteEmployeeId)
                  : null;
                const conflictEmployees = empTeam
                  ? employees.filter((e) => e.teamId === empTeam.id)
                  : employees;
                const conflictSettings = empTeam
                  ? { ...settings, minPresentEmployees: empTeam.minPresentEmployees }
                  : settings;
                const conflicts = evaluateConflicts(
                  {
                    id: absence.id,
                    employeeId: absence.employeeId,
                    type: absence.type,
                    startDate: absence.startDate,
                    endDate: absence.endDate,
                    substituteEmployeeId: absence.substituteEmployeeId,
                  },
                  conflictEmployees,
                  absences,
                  conflictSettings,
                );
                const style = ABSENCE_BADGE_STYLES[absence.type];
                const lastUpdateEvent = (absence.history ?? [])
                  .filter((ev) => ev.action === 'updated')
                  .sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];

                return (
                  <div
                    key={absence.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center gap-4"
                  >
                    <div className="flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {emp?.name ?? 'Unbekannt'}
                        </span>
                        {empTeam && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: empTeam.color }}
                            />
                            {empTeam.name}
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-full border ${style.bg} ${style.text} ${style.border}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
                          {ABSENCE_TYPE_META[absence.type].label}
                        </span>
                        {lastUpdateEvent && (
                          <span className="inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                            Geändert
                          </span>
                        )}
                        <span className="text-xs font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded-full">
                          {formatDateRangeDe(absence.startDate, absence.endDate)}
                          {absence.isHalfDay ? ' (½ Tag)' : ''}
                        </span>
                        <span className="text-xs text-slate-500">
                          Urlaubsabzug: <strong>{formatDaysDe(absence.deductedDays)}</strong>
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                        {sub && (
                          <span>
                            Vertretung: <strong className="text-slate-800">{sub.name}</strong>
                          </span>
                        )}
                        {absence.note && <span>Notiz: „{absence.note}“</span>}
                        {lastUpdateEvent && (
                          <span className="text-sky-700">
                            Letzte Änderung: {formatDateTimeDe(lastUpdateEvent.timestamp)} von{' '}
                            <strong>{lastUpdateEvent.actorName}</strong>
                          </span>
                        )}
                      </div>

                      {conflicts.warnings.length > 0 && (
                        <div className="pt-1">
                          <ConflictWarningsList
                            conflicts={conflicts}
                            employees={employees}
                            absences={absences}
                            settings={settings}
                            referenceYear={Number(absence.startDate.slice(0, 4))}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenAbsenceDetail(absence, true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white text-slate-700 border border-slate-300 text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Bearbeiten
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecideAbsence(absence.id, 'approve')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        Freigeben
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecideAbsence(absence.id, 'reject')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-50 transition cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                        Ablehnen
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}

      {/* Admin 1-Click Shift Swap Approvals */}
      {currentUser.role === 'admin' && openAdminSwaps.length > 0 && (
        <section className="bg-white rounded-2xl border border-[#DDE3EC] border-l-4 border-l-[#004B9B] shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-[#004B9B]" />
              <h3 className="font-semibold text-[#222222]">
                Offene Schichttausch-Freigaben ({openAdminSwaps.length})
              </h3>
            </div>
            <span className="text-xs text-slate-500">Admin hat die letzte Entscheidung</span>
          </div>
          <div className="divide-y divide-slate-100">
            {openAdminSwaps.map((swap) => {
              const requester = employeeMap.get(swap.requesterId);
              const target = employeeMap.get(swap.targetEmployeeId);
              const colleagueApproved = swap.status === 'colleague_approved';
              const busy = swapBusyId === swap.id;
              return (
                <div key={swap.id} className="p-5 flex flex-col lg:flex-row lg:items-center gap-4">
                  <div className="flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {requester?.name ?? 'Unbekannt'}
                      </span>
                      <ArrowLeftRight className="w-3.5 h-3.5 text-slate-400" />
                      <span className="font-semibold text-slate-900">
                        {target?.name ?? 'Unbekannt'}
                      </span>
                      <span
                        className={`inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                          colleagueApproved
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}
                      >
                        {colleagueApproved ? 'Kollege zugestimmt' : 'Wartet auf Kollege'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 space-y-0.5">
                      <div>
                        {formatDateDe(swap.requesterDate)} · {requester?.name ?? 'Unbekannt'}:{' '}
                        <strong className="text-slate-800">
                          {describeSwapShift(swap.requesterId, swap.requesterDate)}
                        </strong>
                      </div>
                      <div>
                        {formatDateDe(swap.targetDate)} · {target?.name ?? 'Unbekannt'}:{' '}
                        <strong className="text-slate-800">
                          {describeSwapShift(swap.targetEmployeeId, swap.targetDate)}
                        </strong>
                      </div>
                      {swap.note && <div>Notiz: „{swap.note}“</div>}
                    </div>
                    {swapActionError?.id === swap.id && (
                      <div role="alert" className="text-xs font-medium text-rose-700">
                        {swapActionError.message}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSwapAction(swap.id, 'admin_approve')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-4 h-4" />
                      {colleagueApproved ? 'Freigeben & tauschen' : 'Direkt freigeben'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSwapAction(swap.id, 'admin_reject')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-4 h-4" />
                      Ablehnen
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Lower 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Own Absences + Complete History */}
        <section className="lg:col-span-2 bg-white rounded-2xl border border-[#DDE3EC] shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <CalendarCheck2 className="w-4 h-4 text-[#004B9B]" />
              <h3 className="font-semibold text-slate-900">Meine Anträge &amp; Abwesenheiten</h3>
            </div>

            <div className="inline-flex items-center rounded-xl bg-slate-100 p-1 border border-slate-200 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setSectionTab('requests')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  sectionTab === 'requests'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Anträge ({requestsScope === 'team' && currentUser.role === 'admin' ? absences.length : ownAbsenceCount})
              </button>
              <button
                type="button"
                onClick={() => setSectionTab('history')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  sectionTab === 'history'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Komplette Historie ({visibleTimeline.length})
              </button>
            </div>
          </div>

          {sectionTab === 'requests' ? (
            <>
              {/* Filter bar for requests */}
              <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center gap-2">
                {currentUser.role === 'admin' && (
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setRequestsScope('mine')}
                      className={`px-2 py-1 rounded-md font-medium cursor-pointer ${
                        requestsScope === 'mine'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Nur meine
                    </button>
                    <button
                      type="button"
                      onClick={() => setRequestsScope('team')}
                      className={`px-2 py-1 rounded-md font-medium cursor-pointer ${
                        requestsScope === 'team'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Alle (Team)
                    </button>
                  </div>
                )}

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as AbsenceStatus | 'all')}
                  aria-label="Status filtern"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  <option value="all">Alle Status</option>
                  <option value="pending">Ausstehend</option>
                  <option value="approved">Genehmigt</option>
                  <option value="rejected">Abgelehnt</option>
                  <option value="cancelled">Storniert</option>
                </select>

                <select
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value)}
                  aria-label="Jahr filtern"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  <option value="all">Alle Jahre</option>
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>

                <span className="ml-auto text-[11px] text-slate-500">
                  Klick auf Zeile öffnet Antrags-Verlauf
                </span>
              </div>

              {scopedAbsences.length === 0 ? (
                <div className="px-5 py-5 text-center text-sm text-slate-500">
                  Keine Anträge für die gewählten Filter gefunden.
                </div>
              ) : (
                <>
                  {/* Mobile cards */}
                  <ul className="md:hidden divide-y divide-slate-100">
                    {scopedAbsences.map((a) => {
                      const typeStyle = ABSENCE_BADGE_STYLES[a.type];
                      const statusMeta = STATUS_META[a.status];
                      const emp = employeeMap.get(a.employeeId);
                      const isExpanded = expandedAbsenceId === a.id;
                      const historyEvents = isExpanded
                        ? buildAbsenceHistory(a, employeeMap)
                        : [];
                      const canEdit =
                        currentUser.role === 'admin' ||
                        (a.employeeId === currentUser.id &&
                          (a.status === 'pending' || a.status === 'approved'));

                      return (
                        <li key={a.id} className="px-4 py-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {formatDateRangeDe(a.startDate, a.endDate)}
                              {a.isHalfDay ? (
                                <span className="text-xs text-slate-500 ml-1">(½ Tag)</span>
                              ) : null}
                            </span>
                            <span
                              className={`inline-flex text-[11px] font-medium px-2 py-0.5 rounded-full ${statusMeta.className}`}
                            >
                              {statusMeta.label}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                            <span
                              className={`inline-flex items-center gap-1.5 font-medium px-2 py-0.5 rounded-full border ${typeStyle.bg} ${typeStyle.text} ${typeStyle.border}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${typeStyle.dot}`} />
                              {ABSENCE_TYPE_META[a.type].shortLabel}
                            </span>
                            {currentUser.role === 'admin' && requestsScope === 'team' && (
                              <span className="font-medium text-slate-800">
                                {emp?.name ?? 'Unbekannt'}
                              </span>
                            )}
                            <span>
                              Urlaubsabzug:{' '}
                              <strong className="text-slate-800">
                                {formatDaysDe(a.deductedDays)}
                              </strong>
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => onOpenAbsenceDetail(a, true)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                Bearbeiten
                              </button>
                            )}
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() =>
                                setExpandedAbsenceId((prev) => (prev === a.id ? null : a.id))
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              {isExpanded ? 'Schließen' : 'Verlauf'}
                            </button>
                            {a.status === 'pending' && a.employeeId === currentUser.id && (
                              <button
                                type="button"
                                onClick={() => onDecideAbsence(a.id, 'cancel')}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Stornieren
                              </button>
                            )}
                          </div>

                          {isExpanded && (
                            <div className="ui-panel-enter rounded-xl bg-slate-50 border border-slate-200/70 px-3.5 py-3">
                              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">
                                Änderungs- &amp; Antragsverlauf
                              </div>
                              <ol className="space-y-2 border-l-2 border-slate-200 pl-3">
                                {historyEvents.map((ev) => (
                                  <li key={ev.id} className="text-xs">
                                    <div className="font-semibold text-slate-900">
                                      {ev.summary}
                                    </div>
                                    <div className="text-slate-500">
                                      {formatDateTimeDe(ev.timestamp)} · von{' '}
                                      <strong className="text-slate-700">{ev.actorName}</strong>
                                    </div>
                                    {ev.note && (
                                      <div className="text-slate-600 mt-0.5">
                                        Notiz: „{ev.note}“
                                      </div>
                                    )}
                                  </li>
                                ))}
                              </ol>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  {/* Tablet / Desktop table with sticky right action column */}
                  <div
                    role="region"
                    aria-label="Abwesenheitsanträge"
                    tabIndex={0}
                    className="hidden md:block overflow-x-auto timeline-scroll"
                  >
                    <table className="w-full text-sm border-separate border-spacing-0">
                      <thead className="bg-slate-50 text-xs text-slate-500 uppercase tracking-wide">
                        <tr>
                          <th scope="col" className="text-left px-5 py-3 font-medium border-b border-slate-200/70">
                            Zeitraum
                          </th>
                          {currentUser.role === 'admin' && requestsScope === 'team' && (
                            <th scope="col" className="text-left px-3 py-3 font-medium border-b border-slate-200/70">
                              Mitarbeiter
                            </th>
                          )}
                          <th scope="col" className="text-left px-3 py-3 font-medium border-b border-slate-200/70">
                            Art
                          </th>
                          <th scope="col" className="text-right px-3 py-3 font-medium border-b border-slate-200/70">
                            Abzug
                          </th>
                          <th scope="col" className="text-left px-3 py-3 font-medium border-b border-slate-200/70">
                            Status
                          </th>
                          <th
                            scope="col"
                            className="sticky right-0 z-20 bg-slate-50 text-right px-4 py-3 font-medium border-b border-l border-slate-200/70 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)]"
                          >
                            Aktion
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {scopedAbsences.map((a) => {
                          const typeStyle = ABSENCE_BADGE_STYLES[a.type];
                          const statusMeta = STATUS_META[a.status];
                          const emp = employeeMap.get(a.employeeId);
                          const isExpanded = expandedAbsenceId === a.id;
                          const historyEvents = isExpanded
                            ? buildAbsenceHistory(a, employeeMap)
                            : [];
                          const colSpan =
                            currentUser.role === 'admin' && requestsScope === 'team' ? 6 : 5;

                          return (
                            <Fragment key={a.id}>
                              <tr
                                onClick={() =>
                                  setExpandedAbsenceId((prev) => (prev === a.id ? null : a.id))
                                }
                                className="group hover:bg-slate-50 cursor-pointer transition-colors"
                              >
                                <td className="px-5 py-3 font-medium text-slate-900 whitespace-nowrap border-b border-slate-100">
                                  <span className="inline-flex items-center gap-1.5">
                                    {isExpanded ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                                    )}
                                    <span>
                                      {formatDateRangeDe(a.startDate, a.endDate)}
                                      {a.isHalfDay ? (
                                        <span className="text-xs text-slate-500 ml-1">(½)</span>
                                      ) : null}
                                    </span>
                                  </span>
                                </td>
                                {currentUser.role === 'admin' && requestsScope === 'team' && (
                                  <td className="px-3 py-3 text-slate-700 whitespace-nowrap border-b border-slate-100">
                                    {emp?.name ?? 'Unbekannt'}
                                  </td>
                                )}
                                <td className="px-3 py-3 whitespace-nowrap border-b border-slate-100">
                                  <span
                                    className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-full border ${typeStyle.bg} ${typeStyle.text} ${typeStyle.border}`}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${typeStyle.dot}`} />
                                    {ABSENCE_TYPE_META[a.type].shortLabel}
                                  </span>
                                </td>
                                <td className="px-3 py-3 text-right text-slate-700 whitespace-nowrap border-b border-slate-100">
                                  {formatDaysDe(a.deductedDays)}
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap border-b border-slate-100">
                                  <span
                                    className={`inline-flex text-xs font-medium px-2 py-0.5 rounded-full ${statusMeta.className}`}
                                  >
                                    {statusMeta.label}
                                  </span>
                                </td>
                                <td
                                  className="sticky right-0 z-10 bg-white group-hover:bg-slate-50 px-4 py-3 text-right whitespace-nowrap border-b border-l border-slate-100 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)] transition-colors"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="inline-flex items-center gap-2">
                                    {(currentUser.role === 'admin' ||
                                      (a.employeeId === currentUser.id &&
                                        (a.status === 'pending' || a.status === 'approved'))) && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenAbsenceDetail(a, true)}
                                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-blue-700 transition cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                        Bearbeiten
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      aria-expanded={isExpanded}
                                      onClick={() =>
                                        setExpandedAbsenceId((prev) =>
                                          prev === a.id ? null : a.id,
                                        )
                                      }
                                      className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                                    >
                                      {isExpanded ? 'Schließen' : 'Verlauf'}
                                    </button>
                                    {a.status === 'pending' && a.employeeId === currentUser.id && (
                                      <button
                                        type="button"
                                        onClick={() => onDecideAbsence(a.id, 'cancel')}
                                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-rose-600 transition cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                        Stornieren
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>

                              {isExpanded && (
                                <tr className="bg-slate-50/70">
                                  <td colSpan={colSpan} className="px-6 py-3.5 border-b border-slate-100">
                                    <div className="ui-panel-enter">
                                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">
                                        Änderungs- &amp; Antragsverlauf
                                      </div>
                                      <ol className="space-y-2 border-l-2 border-slate-200 pl-3.5">
                                        {historyEvents.map((ev) => (
                                          <li key={ev.id} className="text-xs">
                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                              <span className="font-semibold text-slate-900">
                                                {ev.summary}
                                              </span>
                                              <span className="text-slate-500">
                                                · {formatDateTimeDe(ev.timestamp)} · von{' '}
                                                <strong className="text-slate-700">
                                                  {ev.actorName}
                                                </strong>
                                              </span>
                                            </div>
                                            {ev.note && (
                                              <div className="text-slate-600 mt-0.5">
                                                Notiz: „{ev.note}“
                                              </div>
                                            )}
                                          </li>
                                        ))}
                                      </ol>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          ) : (
            /* Complete History Timeline Tab */
            <div>
              <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center gap-2">
                {currentUser.role === 'admin' && (
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setHistoryScope('team')}
                      className={`px-2 py-1 rounded-md font-medium cursor-pointer ${
                        historyScope === 'team'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Gesamtes Team
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryScope('mine')}
                      className={`px-2 py-1 rounded-md font-medium cursor-pointer ${
                        historyScope === 'mine'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Nur meine
                    </button>
                  </div>
                )}

                <select
                  value={historyCategory}
                  onChange={(e) => setHistoryCategory(e.target.value as HistoryCategory | 'all')}
                  aria-label="Kategorie filtern"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  <option value="all">Alle Ereignisse</option>
                  <option value="absence">Anträge &amp; Freigaben</option>
                  <option value="employee">Kontingent &amp; Mitarbeiter</option>
                  <option value="team">Teams</option>
                  <option value="settings">Einstellungen</option>
                  <option value="shift">Schichtplan</option>
                </select>

                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Historie durchsuchen…"
                    className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              </div>

              {visibleTimeline.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Keine Historien-Einträge für die aktuellen Filter gefunden.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                  {visibleTimeline.map((entry) => {
                    const badge = ACTION_BADGE_META[entry.action];
                    const CategoryIcon =
                      entry.category === 'employee'
                        ? UserCog
                        : entry.category === 'team'
                          ? Layers
                          : entry.category === 'settings'
                            ? Settings
                            : entry.category === 'shift'
                              ? CalendarClock
                              : CalendarCheck2;

                    return (
                      <li key={entry.id} className="px-5 py-3.5 hover:bg-slate-50/70">
                        <div className="flex items-start gap-3">
                          <span className="w-7 h-7 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 mt-0.5 text-slate-600">
                            <CategoryIcon className="w-3.5 h-3.5" />
                          </span>

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {formatDateTimeDe(entry.timestamp)}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                von <strong className="text-slate-700">{entry.actorName}</strong>
                              </span>
                            </div>

                            <div className="text-sm font-medium text-slate-900">
                              {entry.summary}
                            </div>

                            {entry.details.length > 0 && (
                              <ul className="flex flex-wrap gap-1.5 pt-0.5">
                                {entry.details.map((detail, idx) => (
                                  <li
                                    key={idx}
                                    className="text-[11px] text-slate-700 bg-slate-100 rounded-md px-2 py-0.5"
                                  >
                                    {detail}
                                  </li>
                                ))}
                              </ul>
                            )}

                            {entry.note && (
                              <div className="text-xs text-slate-600 italic">
                                Notiz: „{entry.note}“
                              </div>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* Right column: Live team presence + Upcoming RLP Holidays */}
        <div className="space-y-6 self-start">
          <section className="bg-white rounded-2xl border border-[#DDE3EC] shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
              <Users className="w-4 h-4 text-[#004B9B]" />
              <h3 className="font-semibold text-[#222222]">
                Anwesenheit heute · Koblenz
              </h3>
            </div>
            <div className="p-5 space-y-3.5">
              {todayTeamPresence.map(({ team, total, present }) => {
                const pct = total > 0 ? Math.round((present / total) * 100) : 0;
                return (
                  <div key={team.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#222222] truncate">
                        {team.name}
                      </span>
                      <span className="text-slate-600 whitespace-nowrap">
                        <strong className="text-[#003B7A]">{present}</strong> / {total} anwesend
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#004B9B] rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="pt-1 text-[11px] text-slate-500">
                Aktueller Stand: {formatDateDe(todayIso)}
              </div>
            </div>
          </section>

          {/* Upcoming Substitutions for Current User */}
          {(() => {
            const upcomingSubstitutions = absences
              .filter(
                (a) =>
                  a.substituteEmployeeId === currentUser.id &&
                  (a.status === 'approved' || a.status === 'pending') &&
                  a.endDate >= todayIso,
              )
              .sort((a, b) => a.startDate.localeCompare(b.startDate))
              .slice(0, 6);

            return (
              <section className="bg-white rounded-2xl border border-[#DDE3EC] shadow-xs overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#004B9B]" />
                    <h3 className="font-semibold text-[#222222]">
                      Meine kommenden Vertretungen
                    </h3>
                  </div>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[#EEF4FB] text-[#003B7A]">
                    {upcomingSubstitutions.length}
                  </span>
                </div>
                {upcomingSubstitutions.length === 0 ? (
                  <div className="px-5 py-3 text-xs text-slate-500">
                    Aktuell bist du für keine kommenden Abwesenheiten als Vertretung eingetragen.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {upcomingSubstitutions.map((abs) => {
                      const absentEmp = employeeMap.get(abs.employeeId);
                      const typeMeta = ABSENCE_TYPE_META[abs.type];
                      return (
                        <li
                          key={abs.id}
                          onClick={() => onOpenAbsenceDetail(abs, false)}
                          className="px-5 py-3 hover:bg-[#F4F6F9] transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#222222] truncate">
                              {absentEmp?.name ?? 'Kollege'}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                                abs.status === 'approved'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {abs.status === 'approved' ? 'Genehmigt' : 'Ausstehend'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">
                            {typeMeta.shortLabel} · {formatDateRangeDe(abs.startDate, abs.endDate)}
                            {abs.isHalfDay ? ' (½ Tag)' : ''}
                          </div>
                          {abs.note && (
                            <div className="text-[11px] text-slate-500 italic mt-0.5 truncate">
                              „{abs.note}“
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })()}

          <section className="bg-white rounded-2xl border border-[#DDE3EC] shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#004B9B]" />
              <h3 className="font-semibold text-[#222222]">
                Nächste Feiertage ({settings.defaultState})
              </h3>
            </div>
            <ul className="divide-y divide-slate-100">
              {upcomingHolidays.map((h) => {
                const dow = getIsoWeekday(h.date);
                const isBridgeHint = dow === 2 || dow === 4;
                const weekdayLabels: Record<number, string> = {
                  1: 'Mo',
                  2: 'Di',
                  3: 'Mi',
                  4: 'Do',
                  5: 'Fr',
                  6: 'Sa',
                  7: 'So',
                };
                return (
                  <li key={h.date} className="px-5 py-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-[#222222]">{h.name}</div>
                      <div className="text-xs text-slate-500">
                        {weekdayLabels[dow]}, {formatDateDe(h.date)}
                        {h.isStateSpecific && (
                          <span className="ml-1.5 text-[10px] font-semibold uppercase text-[#003B7A] bg-[#EBF2FA] border border-[#BFD5EE] px-1.5 py-0.5 rounded">
                            RLP/Land
                          </span>
                        )}
                      </div>
                    </div>
                    {isBridgeHint && (
                      <span className="text-[11px] font-semibold text-[#003B7A] bg-[#FFF8E1] border border-[#F7D774] px-2 py-0.5 rounded-full shrink-0">
                        Brückentag
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

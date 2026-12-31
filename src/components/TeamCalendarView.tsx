import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Filter,
  GraduationCap,
  GripVertical,
  Plus,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { getGermanHolidays, getIsoWeekday } from '../../shared/holidays';
import { getSchoolHolidayMap } from '../../shared/schoolHolidays';
import {
  ABSENCE_TYPE_META,
  type Absence,
  type AbsenceType,
  type Employee,
  type ShiftPlanData,
  type Team,
  type TeamSettings,
} from '../../shared/types';
import type { AppMode } from '../lib/apiClient';
import {
  ABSENCE_BADGE_STYLES,
  MONTH_NAMES_DE,
  WEEKDAY_INITIAL_DE,
  WEEKDAY_SHORT_DE,
  formatDateDe,
  formatDateRangeDe,
  formatWorkingDaysCompact,
  getDaysInMonthIso,
  getInitials,
  getMonthsOfYearWithDays,
  getStateName,
  hexToRgba,
} from '../lib/format';
import { CalendarExportModal } from './CalendarExportModal';

interface TeamCalendarViewProps {
  mode: AppMode;
  currentUserId: string;
  teams: Team[];
  employees: Employee[];
  absences: Absence[];
  settings: TeamSettings;
  shifts: ShiftPlanData;
  onOpenNewModal: (prefillDate?: string) => void;
  onSelectAbsence: (absence: Absence) => void;
}

interface DayPresence {
  scheduled: number;
  present: number;
  isHoliday: boolean;
  holidayName: string | null;
}

function getOrderStorageKey(userId: string): string {
  return `urlaubsplanner_employee_order_v1_${userId}`;
}

function loadEmployeeOrder(userId: string): string[] {
  try {
    const raw = localStorage.getItem(getOrderStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveEmployeeOrder(userId: string, order: string[]): void {
  try {
    if (order.length === 0) {
      localStorage.removeItem(getOrderStorageKey(userId));
    } else {
      localStorage.setItem(getOrderStorageKey(userId), JSON.stringify(order));
    }
  } catch {
    // ignore storage errors
  }
}

export function TeamCalendarView({
  mode,
  currentUserId,
  teams,
  employees,
  absences,
  settings,
  shifts,
  onOpenNewModal,
  onSelectAbsence,
}: TeamCalendarViewProps) {
  const now = new Date();
  const [viewMode, setViewMode] = useState<'month' | 'year'>('month');
  const [year, setYear] = useState(now.getUTCFullYear());
  const [monthIndex, setMonthIndex] = useState(now.getUTCMonth());
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [showSchoolHolidays, setShowSchoolHolidays] = useState<boolean>(
    settings.defaultState === 'DE-RP',
  );
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const schoolHolidayMap = useMemo(
    () =>
      showSchoolHolidays
        ? getSchoolHolidayMap(year, settings.defaultState)
        : new Map<string, string>(),
    [showSchoolHolidays, year, settings.defaultState],
  );
  const [typeFilter, setTypeFilter] = useState<AbsenceType | 'all'>('all');
  const [showPending, setShowPending] = useState(true);
  const [customOrder, setCustomOrder] = useState<string[]>(() => loadEmployeeOrder(currentUserId));
  const [reorderMode, setReorderMode] = useState(false);
  const [draggedEmpId, setDraggedEmpId] = useState<string | null>(null);
  const [dragOverEmpId, setDragOverEmpId] = useState<string | null>(null);

  useEffect(() => {
    setCustomOrder(loadEmployeeOrder(currentUserId));
  }, [currentUserId]);

  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const selectedTeam = teamFilter !== 'all' ? teamMap.get(teamFilter) ?? null : null;
  const effectiveMinPresent = selectedTeam
    ? selectedTeam.minPresentEmployees
    : settings.minPresentEmployees;

  const activeEmployees = useMemo(() => {
    const defaultTeamId = teams[0]?.id;
    return employees.filter((e) => {
      if (!e.isActive) return false;
      if (teamFilter !== 'all') {
        return (e.teamId ?? defaultTeamId) === teamFilter;
      }
      return true;
    });
  }, [employees, teams, teamFilter]);

  const orderedEmployees = useMemo(() => {
    if (customOrder.length === 0) return activeEmployees;
    const rank = new Map<string, number>();
    customOrder.forEach((id, idx) => rank.set(id, idx));
    return [...activeEmployees].sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const rb = rank.has(b.id) ? rank.get(b.id)! : Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
  }, [activeEmployees, customOrder]);

  const persistOrder = (nextOrder: string[]) => {
    setCustomOrder(nextOrder);
    saveEmployeeOrder(currentUserId, nextOrder);
  };

  const moveEmployeeByDelta = (empId: string, delta: -1 | 1) => {
    const ids = orderedEmployees.map((e) => e.id);
    const idx = ids.indexOf(empId);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= ids.length) return;
    const next = [...ids];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    persistOrder(next);
  };

  const moveEmployeeToTarget = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const ids = orderedEmployees.map((e) => e.id);
    const fromIdx = ids.indexOf(sourceId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...ids];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    persistOrder(next);
  };

  const handleResetOrder = () => {
    persistOrder([]);
  };

  const monthsOfYear = useMemo(() => getMonthsOfYearWithDays(year), [year]);

  const days = useMemo(() => {
    if (viewMode === 'year') {
      return monthsOfYear.flatMap((m) => m.days);
    }
    return getDaysInMonthIso(year, monthIndex);
  }, [viewMode, monthsOfYear, year, monthIndex]);

  const monthEndSet = useMemo(() => {
    const set = new Set<string>();
    if (viewMode === 'year') {
      for (const m of monthsOfYear) {
        const last = m.days[m.days.length - 1];
        if (last) set.add(last);
      }
    }
    return set;
  }, [viewMode, monthsOfYear]);

  const holidayMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of getGermanHolidays(year, settings.defaultState)) {
      map.set(h.date, h.name);
    }
    return map;
  }, [year, settings.defaultState]);

  const presenceByDate = useMemo(() => {
    const map = new Map<string, DayPresence>();
    const activeCountableAbsences = absences.filter(
      (a) => (a.status === 'approved' || a.status === 'pending') && a.type !== 'remote',
    );

    for (const date of days) {
      const holidayName = holidayMap.get(date) ?? null;
      if (holidayName) {
        map.set(date, { scheduled: 0, present: 0, isHoliday: true, holidayName });
        continue;
      }

      const isoDow = getIsoWeekday(date);
      const scheduledEmployees = orderedEmployees.filter((e) => e.workingDays.includes(isoDow));
      let absentCount = 0;

      for (const emp of scheduledEmployees) {
        const isAbsent = activeCountableAbsences.some(
          (a) => a.employeeId === emp.id && a.startDate <= date && date <= a.endDate,
        );
        if (isAbsent) absentCount += 1;
      }

      map.set(date, {
        scheduled: scheduledEmployees.length,
        present: Math.max(0, scheduledEmployees.length - absentCount),
        isHoliday: false,
        holidayName: null,
      });
    }

    return map;
  }, [days, holidayMap, orderedEmployees, absences]);

  const visibleAbsences = useMemo(
    () =>
      absences.filter((a) => {
        if (a.status === 'rejected' || a.status === 'cancelled') return false;
        if (!showPending && a.status === 'pending') return false;
        if (typeFilter !== 'all' && a.type !== typeFilter) return false;
        return true;
      }),
    [absences, showPending, typeFilter],
  );

  const absencesByEmployee = useMemo(() => {
    const map = new Map<string, Absence[]>();
    for (const emp of orderedEmployees) {
      map.set(emp.id, []);
    }
    for (const a of visibleAbsences) {
      const list = map.get(a.employeeId);
      if (list) list.push(a);
    }
    return map;
  }, [orderedEmployees, visibleAbsences]);

  const handlePrev = () => {
    if (viewMode === 'year') {
      setYear((y) => y - 1);
      return;
    }
    if (monthIndex === 0) {
      setYear((y) => y - 1);
      setMonthIndex(11);
    } else {
      setMonthIndex((m) => m - 1);
    }
  };

  const handleNext = () => {
    if (viewMode === 'year') {
      setYear((y) => y + 1);
      return;
    }
    if (monthIndex === 11) {
      setYear((y) => y + 1);
      setMonthIndex(0);
    } else {
      setMonthIndex((m) => m + 1);
    }
  };

  const handleToday = () => {
    const d = new Date();
    setYear(d.getUTCFullYear());
    setMonthIndex(d.getUTCMonth());
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const isYearView = viewMode === 'year';

  const stickyWidthClass = reorderMode
    ? 'w-[162px] min-w-[162px] max-w-[162px] sm:w-[244px] sm:min-w-[244px] sm:max-w-[244px]'
    : 'w-[126px] min-w-[126px] max-w-[126px] sm:w-[228px] sm:min-w-[228px] sm:max-w-[228px]';

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="no-print bg-white rounded-2xl border border-[#DDE3EC] p-4 shadow-xs flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented View Switcher: Monat / Jahr */}
          <div
            className="inline-flex items-center rounded-xl bg-slate-100 p-1 border border-slate-200"
            role="group"
            aria-label="Kalenderansicht wechseln"
          >
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                viewMode === 'month'
                  ? 'bg-white text-[#003B7A] shadow-xs'
                  : 'text-slate-600 hover:text-[#003B7A]'
              }`}
            >
              Monat
            </button>
            <button
              type="button"
              onClick={() => setViewMode('year')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                viewMode === 'year'
                  ? 'bg-white text-[#003B7A] shadow-xs'
                  : 'text-slate-600 hover:text-[#003B7A]'
              }`}
            >
              Jahr
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrev}
              aria-label={isYearView ? 'Vorheriges Jahr' : 'Vorheriger Monat'}
              className="p-2 rounded-lg border border-[#DDE3EC] hover:bg-slate-50 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-[140px] sm:min-w-[155px] text-center font-bold text-[#222222] text-sm sm:text-base">
              {isYearView ? `Jahr ${year}` : `${MONTH_NAMES_DE[monthIndex]} ${year}`}
            </div>
            <button
              type="button"
              onClick={handleNext}
              aria-label={isYearView ? 'Nächstes Jahr' : 'Nächster Monat'}
              className="p-2 rounded-lg border border-[#DDE3EC] hover:bg-slate-50 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleToday}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 border border-[#DDE3EC] hover:bg-slate-50 cursor-pointer"
            >
              Heute
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {teams.length > 1 && (
            <select
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              aria-label="Team filtern"
              className="rounded-lg border border-[#DDE3EC] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#004B9B]/20"
            >
              <option value="all">Alle Teams ({teams.length})</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <Filter className="w-3.5 h-3.5" />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as AbsenceType | 'all')}
              className="rounded-lg border border-[#DDE3EC] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#004B9B]/20"
            >
              <option value="all">Alle Abwesenheitsarten</option>
              {(Object.keys(ABSENCE_TYPE_META) as AbsenceType[]).map((t) => (
                <option key={t} value={t}>
                  {ABSENCE_TYPE_META[t].label}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 px-2.5 py-1.5 rounded-lg border border-[#DDE3EC] bg-slate-50 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showPending}
              onChange={(e) => setShowPending(e.target.checked)}
              className="rounded border-slate-300 text-[#004B9B]"
            />
            Ausstehende anzeigen
          </label>

          {settings.defaultState === 'DE-RP' && (
            <button
              type="button"
              onClick={() => setShowSchoolHolidays((v) => !v)}
              title="Schulferien Rheinland-Pfalz im Kalender ein-/ausblenden"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                showSchoolHolidays
                  ? 'bg-[#FFFBEB] text-[#7A5400] border-[#FBBA00]'
                  : 'bg-white text-slate-600 border-[#DDE3EC] hover:bg-slate-50'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              Schulferien
            </button>
          )}

          <button
            type="button"
            onClick={() => setReorderMode((v) => !v)}
            title="Reihenfolge der Mitarbeiterzeilen anpassen (Drag & Drop oder Pfeiltasten)"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
              reorderMode
                ? 'bg-[#003B7A] text-white border-[#003B7A]'
                : 'bg-white text-slate-700 border-[#DDE3EC] hover:bg-slate-50'
            }`}
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            Reihenfolge
          </button>

          {reorderMode && customOrder.length > 0 && (
            <button
              type="button"
              onClick={handleResetOrder}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DDE3EC] bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Standard
            </button>
          )}

          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            title="Outlook/Google Kalender-Abo (.ics) oder Excel-Export (.csv)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDE3EC] bg-white text-[#003B7A] text-xs font-semibold hover:bg-[#EEF4FB] transition cursor-pointer"
          >
            <CalendarPlus className="w-3.5 h-3.5 text-[#004B9B]" />
            Abo &amp; Export
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            title="Aktuelle Kalenderansicht drucken oder als PDF speichern"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDE3EC] bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-[#004B9B]" />
            Drucken / PDF
          </button>

          <button
            type="button"
            onClick={() => onOpenNewModal()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Eintragen
          </button>
        </div>
      </div>

      {/* Print-only DACHSER header for clean A4 landscape schedule */}
      <div className="print-only mb-3 pb-2 border-b-2 border-[#003B7A]">
        <div className="flex items-baseline justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#003B7A]">
              DACHSER SE · Niederlassung Koblenz ({settings.defaultState})
            </div>
            <h2 className="text-lg font-bold text-[#222222]">
              Team-Urlaubsplan · {isYearView ? `Jahr ${year}` : `${MONTH_NAMES_DE[monthIndex]} ${year}`}
              {teamFilter !== 'all' && teamMap.get(teamFilter)
                ? ` · ${teamMap.get(teamFilter)!.name}`
                : ` · ${settings.teamName}`}
            </h2>
          </div>
          <div className="text-xs text-slate-600">
            Stand: {formatDateDe(todayIso)}
          </div>
        </div>
      </div>

      {reorderMode && (
        <div className="rounded-xl bg-[#EEF4FB] border border-[#C6D8EC] px-3.5 py-2 text-xs text-[#003B7A] flex flex-wrap items-center justify-between gap-2">
          <span>
            Sortiermodus aktiv: Zeilen per <strong>Drag &amp; Drop</strong> ziehen oder mit{' '}
            <strong>↑ / ↓</strong> verschieben. Die Anordnung wird für deinen Benutzer gespeichert.
          </span>
          <button
            type="button"
            onClick={() => setReorderMode(false)}
            className="text-xs font-semibold text-[#003B7A] hover:underline cursor-pointer"
          >
            Fertig
          </button>
        </div>
      )}

      {/* Timeline Grid */}
      <div className="bg-white rounded-2xl border border-[#DDE3EC] shadow-xs overflow-hidden">
        <div className="overflow-x-auto timeline-scroll">
          <table
            className={`w-full border-collapse ${isYearView ? 'min-w-[8200px]' : 'min-w-[920px]'}`}
          >
            <thead>
              {/* Optional Month Header Row in Year View */}
              {isYearView && (
                <tr className="bg-slate-100 border-b border-[#DDE3EC]">
                  <th
                    className={`sticky left-0 z-20 bg-slate-100 text-left px-2 sm:px-3.5 py-2 text-xs font-semibold text-slate-600 border-r border-slate-300 ${stickyWidthClass}`}
                  >
                    <span className="sm:hidden">{year}</span>
                    <span className="hidden sm:inline">{year} · 12 Monate</span>
                  </th>
                  {monthsOfYear.map((month) => (
                    <th
                      key={month.monthIndex}
                      colSpan={month.days.length}
                      title={`${month.label} ${year} – klicken für Monatsansicht`}
                      onClick={() => {
                        setMonthIndex(month.monthIndex);
                        setViewMode('month');
                      }}
                      className="px-2 py-2 text-center text-xs font-bold text-slate-700 border-r-2 border-slate-300 hover:bg-[#EEF4FB] hover:text-[#003B7A] transition cursor-pointer select-none"
                    >
                      {month.label} {year}
                    </th>
                  ))}
                </tr>
              )}

              {/* Day headers */}
              <tr className="bg-slate-50 border-b border-slate-200">
                <th
                  className={`sticky left-0 z-20 bg-slate-50 text-left px-2 py-2.5 sm:px-3.5 sm:py-3 text-xs font-semibold text-slate-600 border-r border-slate-200 ${stickyWidthClass}`}
                >
                  <span className="sm:hidden">Team ({orderedEmployees.length})</span>
                  <span className="hidden sm:inline">Mitarbeiter ({orderedEmployees.length})</span>
                </th>
                {days.map((date) => {
                  const isoDow = getIsoWeekday(date);
                  const isWeekend = isoDow >= 6;
                  const holidayName = holidayMap.get(date);
                  const schoolHolidayName = schoolHolidayMap.get(date);
                  const isToday = date === todayIso;
                  const isMonthEnd = monthEndSet.has(date);
                  const mmdd = date.slice(5);
                  const isEve =
                    (mmdd === '12-24' && settings.halfDayChristmasEve) ||
                    (mmdd === '12-31' && settings.halfDayNewYearsEve);

                  const baseTitle = holidayName
                    ? `Feiertag (${settings.defaultState}): ${holidayName} (${formatDateDe(date)})`
                    : isEve
                      ? `${mmdd === '12-24' ? 'Heiligabend' : 'Silvester'} (½ Tag · ${formatDateDe(date)})`
                      : formatDateDe(date);

                  return (
                    <th
                      key={date}
                      title={
                        schoolHolidayName
                          ? `${baseTitle} · Schulferien (RLP): ${schoolHolidayName}`
                          : baseTitle
                      }
                      className={`text-center select-none ${
                        isYearView ? 'px-0 py-1 min-w-[22px]' : 'px-0.5 py-1 sm:p-1 min-w-[28px] sm:min-w-[36px]'
                      } ${
                        isMonthEnd ? 'border-r-2 border-slate-300' : 'border-r border-slate-200/70'
                      } ${
                        schoolHolidayName ? 'border-t-2 border-t-[#FBBA00]' : ''
                      } ${
                        holidayName
                          ? 'bg-violet-100/80 text-violet-900'
                          : isWeekend
                            ? 'bg-slate-100 text-slate-400'
                            : isToday
                              ? 'bg-[#EEF4FB] text-[#003B7A]'
                              : schoolHolidayName
                                ? 'bg-[#FFFBEB] text-[#7A5400]'
                                : 'text-slate-600'
                      }`}
                    >
                      <div
                        className={`font-medium uppercase leading-tight ${
                          isYearView ? 'text-[9px]' : 'text-[9px] sm:text-[10px]'
                        }`}
                      >
                        {isYearView ? WEEKDAY_INITIAL_DE[isoDow] : WEEKDAY_SHORT_DE[isoDow]}
                      </div>
                      <div
                        className={`font-bold leading-tight mt-0.5 ${
                          isYearView ? 'text-[10px]' : 'text-[10px] sm:text-[11px]'
                        } ${
                          isToday
                            ? 'inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#004B9B] text-white'
                            : ''
                        }`}
                      >
                        {Number(date.slice(8))}
                      </div>
                    </th>
                  );
                })}
              </tr>

              {/* Presence summary row */}
              <tr className="bg-slate-50/70 border-b border-slate-200">
                <th
                  className={`sticky left-0 z-20 bg-slate-50 text-left px-2 sm:px-3.5 py-1.5 text-[11px] font-medium text-slate-500 border-r border-slate-200 ${stickyWidthClass}`}
                >
                  <span className="sm:hidden">Min. {effectiveMinPresent}</span>
                  <span className="hidden sm:inline">
                    Anwesend (Min. {effectiveMinPresent})
                  </span>
                </th>
                {days.map((date) => {
                  const summary = presenceByDate.get(date) ?? {
                    scheduled: 0,
                    present: 0,
                    isHoliday: false,
                    holidayName: null,
                  };
                  const isoDow = getIsoWeekday(date);
                  const isWeekend = isoDow >= 6;
                  const isMonthEnd = monthEndSet.has(date);
                  const required = Math.min(effectiveMinPresent, summary.scheduled);
                  const understaffed =
                    !summary.isHoliday &&
                    !isWeekend &&
                    summary.scheduled > 0 &&
                    summary.present < required;

                  return (
                    <th
                      key={date}
                      title={
                        summary.isHoliday
                          ? `${summary.holidayName ?? 'Feiertag'} (${formatDateDe(date)})`
                          : `${formatDateDe(date)}: ${summary.present} von ${summary.scheduled} geplanten Mitarbeitern anwesend`
                      }
                      className={`py-1 text-center text-[10px] font-semibold ${
                        isMonthEnd ? 'border-r-2 border-slate-300' : 'border-r border-slate-200/70'
                      } ${
                        summary.isHoliday
                          ? 'bg-violet-50 text-violet-700'
                          : isWeekend
                            ? 'bg-slate-100 text-slate-300'
                            : understaffed
                              ? 'bg-amber-100 text-amber-900'
                              : 'text-slate-500'
                      }`}
                    >
                      {summary.isHoliday ? (
                        'F'
                      ) : isWeekend ? (
                        '·'
                      ) : (
                        <span className="inline-flex items-center justify-center gap-0.5">
                          {understaffed && !isYearView && (
                            <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                          )}
                          {summary.present}
                        </span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200/80">
              {orderedEmployees.map((emp, rowIdx) => {
                const empAbsences = absencesByEmployee.get(emp.id) ?? [];
                const dayAbsenceMap = new Map<string, Absence>();
                for (const d of days) {
                  const found = empAbsences.find((a) => a.startDate <= d && d <= a.endDate);
                  if (found) dayAbsenceMap.set(d, found);
                }

                const isDragged = draggedEmpId === emp.id;
                const isDragOver = dragOverEmpId === emp.id && draggedEmpId !== emp.id;

                const stickyCellStyle = {
                  backgroundColor: '#ffffff',
                  backgroundImage: `linear-gradient(${hexToRgba(emp.color, 0.13)}, ${hexToRgba(emp.color, 0.13)})`,
                  borderLeft: `4px solid ${emp.color}`,
                };

                return (
                  <tr
                    key={emp.id}
                    draggable
                    onDragStart={(e) => {
                      setDraggedEmpId(emp.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', emp.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverEmpId !== emp.id) {
                        setDragOverEmpId(emp.id);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverEmpId === emp.id) {
                        setDragOverEmpId(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const sourceId = draggedEmpId || e.dataTransfer.getData('text/plain');
                      if (sourceId) {
                        moveEmployeeToTarget(sourceId, emp.id);
                      }
                      setDraggedEmpId(null);
                      setDragOverEmpId(null);
                    }}
                    onDragEnd={() => {
                      setDraggedEmpId(null);
                      setDragOverEmpId(null);
                    }}
                    className={`group transition-opacity ${isDragged ? 'opacity-60' : ''} ${
                      isDragOver ? 'ring-2 ring-inset ring-blue-500' : ''
                    }`}
                  >
                    <td
                      style={stickyCellStyle}
                      title={`${emp.name} · ${formatWorkingDaysCompact(emp.workingDays)} (Zum Umsortieren ziehen)`}
                      className={`sticky left-0 z-10 px-2 py-2 sm:px-3.5 sm:py-2.5 border-r border-slate-200 ${stickyWidthClass}`}
                    >
                      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                        <span
                          className="hidden sm:inline-flex items-center text-slate-400 group-hover:text-slate-600 cursor-grab active:cursor-grabbing shrink-0"
                          title="Zeile verschieben"
                        >
                          <GripVertical className="w-3.5 h-3.5" />
                        </span>
                        <span
                          className="hidden sm:flex w-8 h-8 rounded-full items-center justify-center text-xs font-bold text-white shrink-0 shadow-xs"
                          style={{ backgroundColor: emp.color }}
                        >
                          {getInitials(emp.name)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-medium text-slate-900 truncate leading-tight">
                            {emp.name}
                          </div>
                          <div className="hidden sm:block text-[11px] text-slate-600 truncate">
                            {formatWorkingDaysCompact(emp.workingDays)}
                            {teamFilter === 'all' && emp.teamId && teamMap.get(emp.teamId)
                              ? ` · ${teamMap.get(emp.teamId)!.name}`
                              : ''}
                          </div>
                        </div>
                        <div
                          className={`flex flex-col shrink-0 transition-opacity ${
                            reorderMode
                              ? 'opacity-100'
                              : 'opacity-0 pointer-events-none sm:pointer-events-auto sm:group-hover:opacity-100'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={rowIdx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              moveEmployeeByDelta(emp.id, -1);
                            }}
                            aria-label="Nach oben verschieben"
                            title="Nach oben verschieben"
                            className="p-0.5 rounded text-slate-500 hover:bg-white/80 hover:text-slate-900 disabled:opacity-25 cursor-pointer disabled:cursor-default"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={rowIdx === orderedEmployees.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              moveEmployeeByDelta(emp.id, 1);
                            }}
                            aria-label="Nach unten verschieben"
                            title="Nach unten verschieben"
                            className="p-0.5 rounded text-slate-500 hover:bg-white/80 hover:text-slate-900 disabled:opacity-25 cursor-pointer disabled:cursor-default"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </td>

                    {days.map((date, idx) => {
                      const isoDow = getIsoWeekday(date);
                      const isWeekend = isoDow >= 6;
                      const holidayName = holidayMap.get(date);
                      const isNonWorkday = !emp.workingDays.includes(isoDow);
                      const isMonthEnd = monthEndSet.has(date);

                      const dayAbsence = dayAbsenceMap.get(date);
                      const prevDate = idx > 0 ? days[idx - 1] : null;
                      const nextDate = idx < days.length - 1 ? days[idx + 1] : null;
                      const prevAbsence = prevDate ? dayAbsenceMap.get(prevDate) : undefined;
                      const nextAbsence = nextDate ? dayAbsenceMap.get(nextDate) : undefined;

                      const connectsLeft = Boolean(
                        dayAbsence && prevAbsence && prevAbsence.id === dayAbsence.id,
                      );
                      const connectsRight = Boolean(
                        dayAbsence && nextAbsence && nextAbsence.id === dayAbsence.id,
                      );

                      const style = dayAbsence ? ABSENCE_BADGE_STYLES[dayAbsence.type] : null;
                      const isPending = dayAbsence?.status === 'pending';
                      const isMutedDay = Boolean(holidayName || isWeekend || isNonWorkday);

                      const cellBgStyle = holidayName
                        ? {
                            backgroundColor: 'rgba(139, 92, 246, 0.13)',
                            backgroundImage: `linear-gradient(${hexToRgba(emp.color, 0.06)}, ${hexToRgba(emp.color, 0.06)})`,
                          }
                        : isWeekend || isNonWorkday
                          ? {
                              backgroundColor: '#f1f5f9',
                              backgroundImage: `linear-gradient(${hexToRgba(emp.color, 0.08)}, ${hexToRgba(emp.color, 0.08)})`,
                            }
                          : {
                              backgroundColor: hexToRgba(emp.color, 0.09),
                            };

                      let radiusMarginClass = '';
                      if (!connectsLeft && !connectsRight) {
                        radiusMarginClass = isYearView ? 'rounded-sm mx-0.5' : 'rounded-md mx-1';
                      } else if (!connectsLeft && connectsRight) {
                        radiusMarginClass = isYearView
                          ? 'rounded-l-sm ml-0.5 mr-0'
                          : 'rounded-l-md ml-1 mr-0';
                      } else if (connectsLeft && connectsRight) {
                        radiusMarginClass = 'rounded-none mx-0';
                      } else {
                        radiusMarginClass = isYearView
                          ? 'rounded-r-sm ml-0 mr-0.5'
                          : 'rounded-r-md ml-0 mr-1';
                      }

                      const dividerClass = connectsLeft
                        ? isPending
                          ? 'border-l border-dashed border-[#FBBA00]/70 opacity-95'
                          : 'border-l border-white/40'
                        : '';

                      const pendingBorderClass = isPending
                        ? `bg-[#FFFBEB] border-y-2 border-dashed border-[#FBBA00] text-[#7A5400] ${
                            !connectsLeft ? 'border-l-2' : ''
                          } ${!connectsRight ? 'border-r-2' : ''}`
                        : style?.bar ?? '';

                      const barLabel = isMutedDay
                        ? holidayName
                          ? 'F'
                          : '·'
                        : dayAbsence?.isHalfDay
                          ? '½'
                          : dayAbsence
                            ? ABSENCE_TYPE_META[dayAbsence.type].shortLabel[0]
                            : '';

                      return (
                        <td
                          key={date}
                          style={cellBgStyle}
                          onClick={() => {
                            if (dayAbsence) {
                              onSelectAbsence(dayAbsence);
                            } else if (!holidayName && !isWeekend) {
                              onOpenNewModal(date);
                            }
                          }}
                          title={
                            dayAbsence
                              ? `${emp.name} · ${ABSENCE_TYPE_META[dayAbsence.type].label} (${
                                  isPending ? 'ausstehend' : 'genehmigt'
                                }) · ${formatDateRangeDe(dayAbsence.startDate, dayAbsence.endDate)}${
                                  holidayName
                                    ? ` · Feiertag: ${holidayName} (0 Abzug)`
                                    : isWeekend || isNonWorkday
                                      ? ' · Arbeitsfreier Tag (0 Abzug)'
                                      : ''
                                }${dayAbsence.note ? ` · ${dayAbsence.note}` : ''} · Klicken für Details / Bearbeiten`
                              : holidayName
                                ? `${holidayName} (${formatDateDe(date)})`
                                : isNonWorkday
                                  ? `Arbeitsfreier Tag (${formatDateDe(date)})`
                                  : `Klicken, um am ${formatDateDe(date)} einzutragen`
                          }
                          className={`px-0 py-1.5 text-center h-11 relative transition ${
                            isMonthEnd
                              ? 'border-r-2 border-slate-300'
                              : 'border-r border-slate-200/70'
                          } ${
                            dayAbsence || (!holidayName && !isWeekend)
                              ? 'cursor-pointer hover:brightness-95'
                              : ''
                          }`}
                        >
                          {dayAbsence && style && (
                            <div
                              className={`${isYearView ? 'h-6 text-[9px]' : 'h-7 text-[10px]'} flex items-center justify-center font-bold ${radiusMarginClass} ${pendingBorderClass} ${dividerClass} ${
                                isMutedDay ? 'opacity-45' : ''
                              }`}
                            >
                              {isYearView
                                ? !connectsLeft || dayAbsence.isHalfDay || isMutedDay
                                  ? barLabel
                                  : ''
                                : barLabel}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Legend */}
        <div className="px-4 py-3 bg-[#F4F6F9]/70 border-t border-[#DDE3EC] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
          {(Object.keys(ABSENCE_TYPE_META) as AbsenceType[]).map((t) => (
            <span key={t} className="inline-flex items-center gap-1.5">
              <span className={`w-2.5 h-2.5 rounded-sm ${ABSENCE_BADGE_STYLES[t].dot}`} />
              {ABSENCE_TYPE_META[t].shortLabel}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-2.5 rounded-sm border-2 border-dashed border-[#FBBA00] bg-[#FFFBEB] inline-block" />
            Ausstehend
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#004B9B]/45 inline-block" />
            Wochenende / frei im Zeitraum
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-violet-200 inline-block" />
            Feiertag ({getStateName(settings.defaultState)})
          </span>
          {settings.defaultState === 'DE-RP' && showSchoolHolidays && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#FFFBEB] border-t-2 border-[#FBBA00] border border-amber-200 inline-block" />
              Schulferien (RLP)
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 text-amber-800">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            Unter Mindestbesetzung
          </span>
        </div>
      </div>

      {exportModalOpen && (
        <CalendarExportModal
          mode={mode}
          currentUserId={currentUserId}
          teams={teams}
          employees={employees}
          absences={absences}
          settings={settings}
          shifts={shifts}
          initialYear={year}
          initialTeamId={teamFilter}
          onClose={() => setExportModalOpen(false)}
        />
      )}
    </div>
  );
}

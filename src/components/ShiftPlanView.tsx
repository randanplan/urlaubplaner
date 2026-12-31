import { Fragment, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { buildShiftPlanMatrixCsv } from '../../shared/csvExport';
import { enumerateDateRange, getIsoWeekday } from '../../shared/holidays';
import {
  CUSTOM_SHIFT_COLOR,
  aggregateShiftCountsByDay,
  buildHolidayMapForDates,
  getIsoWeekNumber,
  partitionEmployeesForShiftPlan,
  resolveEffectiveShift,
  sortShiftTemplatesForMatrix,
} from '../../shared/shifts';
import type {
  Absence,
  EffectiveShiftDisplay,
  Employee,
  ShiftPlanData,
  Team,
  TeamSettings,
} from '../../shared/types';
import type { AppMode, UpsertShiftAssignmentInput } from '../lib/apiClient';
import {
  ABSENCE_BADGE_STYLES,
  MONTH_NAMES_DE,
  WEEKDAY_SHORT_DE,
  getInitials,
  getTodayIsoLocal,
  hexToRgba,
} from '../lib/format';
import { CalendarExportModal } from './CalendarExportModal';
import { ShiftCellModal } from './ShiftCellModal';

interface ShiftPlanViewProps {
  mode: AppMode;
  employees: Employee[];
  teams: Team[];
  absences: Absence[];
  settings: TeamSettings;
  shifts: ShiftPlanData;
  currentUser: Employee;
  openSwapCount: number;
  onSaveAssignment: (input: UpsertShiftAssignmentInput) => Promise<void>;
  onDeleteAssignment: (employeeId: string, date: string) => Promise<void>;
  onApplyRotation: (params: {
    startDate: string;
    endDate: string;
    preserveManual: boolean;
    teamId?: string;
  }) => Promise<void>;
  onOpenRotationModal: () => void;
  onOpenSwapModal: (prefillDate?: string) => void;
}

function getMonthDates(year: number, monthIndex: number): string[] {
  const first = `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const last = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return enumerateDateRange(first, last);
}

export function ShiftPlanView({
  mode,
  employees,
  teams,
  absences,
  settings,
  shifts,
  currentUser,
  openSwapCount,
  onSaveAssignment,
  onDeleteAssignment,
  onApplyRotation,
  onOpenRotationModal,
  onOpenSwapModal,
}: ShiftPlanViewProps) {
  const todayIso = getTodayIsoLocal();
  const todayParts = todayIso.split('-').map(Number);

  const [year, setYear] = useState<number>(todayParts[0]);
  const [monthIndex, setMonthIndex] = useState<number>(todayParts[1] - 1);
  const [selectedKw, setSelectedKw] = useState<number | 'all'>('all');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [footerExpanded, setFooterExpanded] = useState<boolean>(false);
  const [printMode, setPrintMode] = useState<boolean>(false);
  const [preserveManual, setPreserveManual] = useState<boolean>(true);
  const [rollingOut, setRollingOut] = useState<boolean>(false);
  const [showIcsModal, setShowIcsModal] = useState<boolean>(false);
  const [selectedCell, setSelectedCell] = useState<{
    employee: Employee;
    date: string;
    effective: EffectiveShiftDisplay;
  } | null>(null);

  const isAdmin = currentUser.role === 'admin';

  const monthDates = useMemo(() => getMonthDates(year, monthIndex), [year, monthIndex]);

  const availableKws = useMemo(() => {
    const kws: number[] = [];
    for (const d of monthDates) {
      const kw = getIsoWeekNumber(d);
      if (!kws.includes(kw)) kws.push(kw);
    }
    return kws;
  }, [monthDates]);

  const visibleDates = useMemo(() => {
    if (selectedKw === 'all') return monthDates;
    return monthDates.filter((d) => getIsoWeekNumber(d) === selectedKw);
  }, [monthDates, selectedKw]);

  const holidayMap = useMemo(
    () => buildHolidayMapForDates(visibleDates, settings.defaultState),
    [visibleDates, settings.defaultState],
  );

  const templateMap = useMemo(
    () => new Map(shifts.templates.map((t) => [t.id, t])),
    [shifts.templates],
  );

  const orderedTemplates = useMemo(
    () => sortShiftTemplatesForMatrix(shifts.templates),
    [shifts.templates],
  );

  const assignmentMap = useMemo(() => {
    const map = new Map<string, (typeof shifts.assignments)[number]>();
    for (const a of shifts.assignments) {
      map.set(`${a.employeeId}::${a.date}`, a);
    }
    return map;
  }, [shifts.assignments]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((e) => {
      if (!e.isActive) return false;
      if (selectedTeamId !== 'all' && e.teamId !== selectedTeamId) return false;
      if (q && !e.name.toLowerCase().includes(q) && !e.department.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [employees, selectedTeamId, searchQuery]);

  const { backofficeEmployees, standardEmployees, employeeGroupMap } = useMemo(
    () => partitionEmployeesForShiftPlan(filteredEmployees, shifts.groups),
    [filteredEmployees, shifts.groups],
  );

  const displayedEmployees = useMemo(
    () => [...backofficeEmployees, ...standardEmployees],
    [backofficeEmployees, standardEmployees],
  );

  const { matrixTemplates, summariesByDate } = useMemo(
    () =>
      aggregateShiftCountsByDay(
        visibleDates,
        displayedEmployees,
        shifts.assignments,
        shifts.templates,
        absences,
        settings,
      ),
    [visibleDates, displayedEmployees, shifts.assignments, shifts.templates, absences, settings],
  );

  const totalWarningsInView = useMemo(() => {
    let total = 0;
    for (const s of summariesByDate.values()) {
      total += s.warningZeroCount;
    }
    return total;
  }, [summariesByDate]);

  const handlePrevMonth = () => {
    setSelectedKw('all');
    if (monthIndex === 0) {
      setYear((y) => y - 1);
      setMonthIndex(11);
    } else {
      setMonthIndex((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    setSelectedKw('all');
    if (monthIndex === 11) {
      setYear((y) => y + 1);
      setMonthIndex(0);
    } else {
      setMonthIndex((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    setYear(todayParts[0]);
    setMonthIndex(todayParts[1] - 1);
    setSelectedKw('all');
  };

  const handleApplyRotationClick = async () => {
    if (visibleDates.length === 0) return;
    setRollingOut(true);
    try {
      await onApplyRotation({
        startDate: visibleDates[0],
        endDate: visibleDates[visibleDates.length - 1],
        preserveManual,
        teamId: selectedTeamId,
      });
    } finally {
      setRollingOut(false);
    }
  };

  const handleTogglePrintView = () => {
    if (!printMode) {
      setPrintMode(true);
      setFooterExpanded(true);
    } else {
      setPrintMode(false);
    }
  };

  const handleDownloadMatrixCsv = () => {
    const csv = buildShiftPlanMatrixCsv({
      dates: visibleDates,
      employees: displayedEmployees,
      groups: shifts.groups,
      assignments: shifts.assignments,
      templates: shifts.templates,
      absences,
      settings: { defaultState: settings.defaultState },
      teams,
    });
    const periodLabel =
      selectedKw === 'all'
        ? String(monthIndex + 1).padStart(2, '0')
        : `kw${String(selectedKw).padStart(2, '0')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `schichtplan-${year}-${periodLabel}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const showMatrixRows = footerExpanded || printMode;

  const renderEmployeeRow = (emp: Employee) => {
    const isOwn = emp.id === currentUser.id;
    const grp = employeeGroupMap.get(emp.id);
    const team = teams.find((t) => t.id === emp.teamId);
    const empColor = emp.color || '#004B9B';

    const stickyCellStyle = {
      backgroundColor: '#ffffff',
      backgroundImage: `linear-gradient(${hexToRgba(empColor, isOwn ? 0.2 : 0.13)}, ${hexToRgba(empColor, isOwn ? 0.2 : 0.13)})`,
      borderLeft: `4px solid ${empColor}`,
    };

    return (
      <tr
        key={emp.id}
        className={`border-b border-[#DDE3EC] transition-colors ${
          isOwn ? 'ring-1 ring-inset ring-[#FBBA00]' : ''
        }`}
      >
        {/* Sticky Employee Cell */}
        <td
          style={stickyCellStyle}
          className="sticky left-0 z-10 w-[160px] min-w-[160px] border-r border-[#DDE3EC] px-3 py-2 sm:w-[220px] sm:min-w-[220px]"
        >
          <div className="flex items-center gap-2.5">
            <span
              className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white shadow-xs sm:flex"
              style={{ backgroundColor: empColor }}
            >
              {getInitials(emp.name)}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold text-slate-900">{emp.name}</span>
                {isOwn && (
                  <span className="rounded bg-[#FBBA00] px-1.5 py-0.5 text-[10px] font-bold text-[#003B7A]">
                    Ich
                  </span>
                )}
              </div>
              <div className="truncate text-[10px] text-slate-600">
                {grp ? grp.name : team?.name ?? emp.department}
              </div>
            </div>
          </div>
        </td>

        {/* Day Cells */}
        {visibleDates.map((date) => {
          const weekday = getIsoWeekday(date);
          const isWeekend = weekday === 6 || weekday === 7;
          const isToday = date === todayIso;
          const isWorkingDay = emp.workingDays.includes(weekday);
          const assignment = assignmentMap.get(`${emp.id}::${date}`) ?? null;
          const effective = resolveEffectiveShift(
            date,
            emp.id,
            assignment,
            templateMap,
            absences,
            settings,
            holidayMap,
          );

          const cellBgStyle =
            effective.blockInfo.reason === 'holiday'
              ? {
                  backgroundColor: 'rgba(139, 92, 246, 0.13)',
                  backgroundImage: `linear-gradient(${hexToRgba(empColor, 0.06)}, ${hexToRgba(empColor, 0.06)})`,
                }
              : isWeekend || !isWorkingDay
                ? {
                    backgroundColor: '#f1f5f9',
                    backgroundImage: `linear-gradient(${hexToRgba(empColor, 0.08)}, ${hexToRgba(empColor, 0.08)})`,
                  }
                : {
                    backgroundColor: hexToRgba(empColor, isOwn ? 0.14 : 0.09),
                  };

          let tooltip = `${emp.name} · ${date}`;
          if (effective.status === 'active') {
            tooltip += ` · ${effective.label} (${effective.startTime}–${effective.endTime})`;
            if (effective.blockInfo.isRemote) tooltip += ' · Homeoffice';
          } else if (effective.status === 'overridden_by_absence') {
            tooltip += ` · ${effective.blockInfo.label} (überlagert geplante Schicht: ${effective.label})`;
          } else if (effective.blockInfo.blocked) {
            tooltip += ` · ${effective.blockInfo.label}`;
          }

          return (
            <td
              key={date}
              onClick={() => setSelectedCell({ employee: emp, date, effective })}
              title={tooltip}
              style={cellBgStyle}
              className={`relative h-12 min-w-[54px] cursor-pointer border-r border-[#DDE3EC]/80 p-1 text-center align-middle transition hover:ring-2 hover:ring-inset hover:ring-[#004B9B]/40 ${
                isToday ? 'ring-1 ring-inset ring-[#004B9B]/40' : ''
              }`}
            >
              {/* Holiday */}
              {effective.blockInfo.reason === 'holiday' ? (
                <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                  F
                </span>
              ) : effective.blockInfo.reason === 'absence' && effective.blockInfo.absence ? (
                /* Approved Absence (Urlaub / Krank / Sonderurlaub / Gleitzeit) - overlays shift! */
                <div
                  className={`flex flex-col items-center justify-center rounded-md px-1 py-1 text-[10px] font-bold leading-tight ${
                    ABSENCE_BADGE_STYLES[effective.blockInfo.absence.type].bar
                  }`}
                >
                  <span className="truncate max-w-[48px]">
                    {effective.blockInfo.label}
                  </span>
                  {effective.status === 'overridden_by_absence' && effective.shortCode && (
                    <span className="text-[8px] font-normal opacity-80 line-through">
                      {effective.shortCode}
                    </span>
                  )}
                </div>
              ) : effective.status === 'active' ? (
                /* Active Shift Pill */
                <div className="relative flex flex-col items-center justify-center">
                  <div
                    className="w-full rounded-md px-1 py-1 text-white shadow-xs"
                    style={{ backgroundColor: effective.color ?? '#004B9B' }}
                  >
                    <div className="text-[11px] font-bold leading-tight">
                      {effective.shortCode}
                    </div>
                    <div className="text-[9px] leading-tight opacity-90">
                      {effective.startTime}
                    </div>
                  </div>
                  {effective.blockInfo.isRemote && (
                    <span className="absolute -top-1 -right-1 rounded bg-[#60ACE3] px-1 py-0.2 text-[8px] font-extrabold text-white shadow-xs">
                      HO
                    </span>
                  )}
                  {effective.blockInfo.pendingAbsence && (
                    <span
                      className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#FBBA00] ring-1 ring-white"
                      title="Ausstehender Abwesenheitsantrag"
                    />
                  )}
                </div>
              ) : (
                /* Empty Cell */
                <span className="text-[10px] text-slate-300">
                  {isWeekend || !isWorkingDay ? '·' : ''}
                </span>
              )}
            </td>
          );
        })}
      </tr>
    );
  };

  return (
    <div className="space-y-4">
      {/* Print Preview Banner (visible on screen when printMode active, hidden on actual paper) */}
      {printMode && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#004B9B] bg-[#EBF2FA] px-4 py-3 text-sm text-[#003B7A]">
          <div className="flex items-center gap-2">
            <Printer className="h-4 w-4 shrink-0" />
            <span>
              <strong>Druckansicht aktiv (A4 Querformat)</strong> – Fußzeilen-Matrix ist automatisch
              aufgeklappt.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#004B9B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#003B7A]"
            >
              <Printer className="h-3.5 w-3.5" />
              Jetzt drucken / als PDF speichern
            </button>
            <button
              type="button"
              onClick={() => setPrintMode(false)}
              className="rounded-lg border border-[#004B9B]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#003B7A] hover:bg-slate-50"
            >
              Druckansicht schließen
            </button>
          </div>
        </div>
      )}

      {/* Print-only Header */}
      <div className="print-only hidden pb-2">
        <div className="flex items-baseline justify-between border-b-2 border-[#003B7A] pb-1.5">
          <h1 className="text-base font-bold text-[#003B7A]">
            DACHSER {settings.teamName} · Schichtplan – {MONTH_NAMES_DE[monthIndex]} {year}
            {selectedKw !== 'all' ? ` (KW ${selectedKw})` : ''}
          </h1>
          <span className="text-xs text-slate-500">Stand: {todayIso}</span>
        </div>
      </div>

      {/* Main Toolbar (hidden when printing) */}
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-[#DDE3EC] bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Month Navigation */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl border border-[#DDE3EC] bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-[#003B7A]"
                aria-label="Vorheriger Monat"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[130px] px-2 text-center text-sm font-bold text-[#003B7A]">
                {MONTH_NAMES_DE[monthIndex]} {year}
              </span>
              <button
                type="button"
                onClick={handleNextMonth}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-[#003B7A]"
                aria-label="Nächster Monat"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleJumpToday}
              className="rounded-xl border border-[#DDE3EC] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Heute
            </button>

            {/* KW Filter */}
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#DDE3EC] bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setSelectedKw('all')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  selectedKw === 'all'
                    ? 'bg-[#003B7A] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-white'
                }`}
              >
                Alle
              </button>
              {availableKws.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => setSelectedKw(kw)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    selectedKw === kw
                      ? 'bg-[#003B7A] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  KW {kw}
                </button>
              ))}
            </div>
          </div>

          {/* Right Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={handleApplyRotationClick}
                  disabled={rollingOut}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#004B9B] px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#003B7A] disabled:opacity-50"
                  title="Füllt den aktuell sichtbaren Zeitraum (Monat oder KW) anhand der Backoffice-Gruppen & Standard-Rotation (F → FF → S → M)"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${rollingOut ? 'animate-spin' : ''}`} />
                  {rollingOut
                    ? 'Wird gefüllt…'
                    : selectedKw === 'all'
                      ? 'Monat aus Rotation füllen'
                      : `KW ${selectedKw} aus Rotation füllen`}
                </button>

                <button
                  type="button"
                  onClick={onOpenRotationModal}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDE3EC] bg-white px-3 py-2 text-xs font-semibold text-[#003B7A] hover:bg-slate-50"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Rotation & Gruppen
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => onOpenSwapModal()}
              className="relative inline-flex items-center gap-1.5 rounded-xl border border-[#DDE3EC] bg-white px-3 py-2 text-xs font-semibold text-[#003B7A] hover:bg-slate-50"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Schichttausch
              {openSwapCount > 0 && (
                <span className="ml-0.5 rounded-full bg-[#FBBA00] px-1.5 py-0.5 text-[10px] font-bold text-[#003B7A]">
                  {openSwapCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleTogglePrintView}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                printMode
                  ? 'border-[#004B9B] bg-[#EBF2FA] text-[#003B7A]'
                  : 'border-[#DDE3EC] bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Printer className="h-3.5 w-3.5" />
              Druckansicht
            </button>

            <button
              type="button"
              onClick={handleDownloadMatrixCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDE3EC] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              title="Sichtbaren Zeitraum als Excel-/CSV-Matrix exportieren"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel-Export
            </button>

            <button
              type="button"
              onClick={() => setShowIcsModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDE3EC] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              title="Schichten im Kalender-Abo (Outlook, Google, Apple) einbinden"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              ICS-Abo
            </button>
          </div>
        </div>

        {/* Second Toolbar Row: Team Filter, Search & Preserve Manual Checkbox */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DDE3EC]/70 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {teams.length > 1 && (
              <select
                value={selectedTeamId}
                onChange={(e) => setSelectedTeamId(e.target.value)}
                className="rounded-xl border border-[#DDE3EC] bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                <option value="all">Alle Teams</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Mitarbeiter suchen…"
                className="w-48 rounded-xl border border-[#DDE3EC] bg-white py-1.5 pr-3 pl-8 text-xs text-slate-700 focus:border-[#004B9B] focus:outline-none"
              />
            </div>
          </div>

          {isAdmin && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={preserveManual}
                onChange={(e) => setPreserveManual(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-[#004B9B]"
              />
              Manuell geänderte Tage beim Ausrollen behalten
            </label>
          )}
        </div>
      </div>

      {/* Main Shift Plan Matrix Card */}
      <div className="shift-print-container overflow-hidden rounded-2xl border border-[#DDE3EC] bg-white shadow-xs">
        <div className="timeline-scroll overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              {/* Day Header Row */}
              <tr className="border-b border-[#DDE3EC] bg-slate-50">
                <th className="sticky left-0 z-20 w-[160px] min-w-[160px] border-r border-[#DDE3EC] bg-slate-50 px-3 py-2.5 text-xs font-bold text-[#003B7A] sm:w-[220px] sm:min-w-[220px]">
                  Mitarbeiter / Bereich
                </th>
                {visibleDates.map((date) => {
                  const weekday = getIsoWeekday(date);
                  const isWeekend = weekday === 6 || weekday === 7;
                  const isToday = date === todayIso;
                  const holidayName = holidayMap.get(date);
                  const dayNum = date.slice(8, 10);
                  const kw = getIsoWeekNumber(date);

                  return (
                    <th
                      key={date}
                      title={holidayName ? `${date} · ${holidayName}` : `${date} · KW ${kw}`}
                      className={`min-w-[54px] border-r border-[#DDE3EC]/80 px-1 py-2 text-center ${
                        holidayName
                          ? 'bg-amber-50'
                          : isWeekend
                            ? 'bg-slate-100'
                            : 'bg-slate-50'
                      }`}
                    >
                      <div className="text-[10px] font-medium text-slate-500">
                        {WEEKDAY_SHORT_DE[weekday]}
                        {weekday === 1 && (
                          <span className="ml-0.5 text-[9px] font-bold text-[#004B9B]">
                            ·{kw}
                          </span>
                        )}
                      </div>
                      <div
                        className={`mx-auto mt-0.5 flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                          isToday
                            ? 'bg-[#004B9B] text-white'
                            : holidayName
                              ? 'text-amber-800'
                              : isWeekend
                                ? 'text-slate-400'
                                : 'text-slate-800'
                        }`}
                      >
                        {dayNum}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {/* Section 1: Fixed Backoffice Employees (BO1 / BO2) */}
              {backofficeEmployees.length > 0 && (
                <>
                  <tr className="border-b border-[#DDE3EC] bg-teal-50/60">
                    <td
                      colSpan={visibleDates.length + 1}
                      className="sticky left-0 z-10 px-3 py-1.5 text-[11px] font-bold tracking-wide text-teal-900 uppercase"
                    >
                      Backoffice (Fixiert – BO1 / BO2)
                    </td>
                  </tr>
                  {backofficeEmployees.map(renderEmployeeRow)}
                </>
              )}

              {/* Section 2: Standard Rotating Employees (F -> FF -> S -> M) */}
              {standardEmployees.length > 0 && (
                <>
                  <tr className="border-t-2 border-b border-[#DDE3EC] bg-slate-100/80">
                    <td
                      colSpan={visibleDates.length + 1}
                      className="sticky left-0 z-10 px-3 py-1.5 text-[11px] font-bold tracking-wide text-[#003B7A] uppercase"
                    >
                      Standard-Schichten (Rotation: F → FF → S → M)
                    </td>
                  </tr>
                  {standardEmployees.map(renderEmployeeRow)}
                </>
              )}

              {displayedEmployees.length === 0 && (
                <tr>
                  <td
                    colSpan={visibleDates.length + 1}
                    className="px-4 py-8 text-center text-sm text-slate-500"
                  >
                    Keine Mitarbeiter für die aktuelle Filterauswahl gefunden.
                  </td>
                </tr>
              )}
            </tbody>

            {/* Collapsible Fixed-Order Matrix Footer */}
            <tfoot>
              {/* Compact Summary / Warning Row (always visible, toggles expanded matrix) */}
              <tr
                onClick={() => setFooterExpanded((prev) => !prev)}
                className="cursor-pointer border-t-2 border-[#003B7A]/25 bg-slate-50 transition hover:bg-slate-100"
              >
                <td className="sticky left-0 z-10 border-r border-[#DDE3EC] bg-slate-50 px-3 py-2.5 text-xs font-bold text-[#003B7A]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span>Besetzung / Tag</span>
                      {totalWarningsInView > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          {totalWarningsInView}
                        </span>
                      )}
                    </div>
                    <span className="no-print text-slate-400">
                      {showMatrixRows ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </span>
                  </div>
                </td>

                {visibleDates.map((date) => {
                  const summary = summariesByDate.get(date);
                  const weekday = getIsoWeekday(date);
                  const isWeekend = weekday === 6 || weekday === 7;

                  if (!summary || (isWeekend && summary.totalActive === 0 && summary.warningZeroCount === 0)) {
                    return (
                      <td
                        key={date}
                        className="border-r border-[#DDE3EC]/80 bg-slate-100/70 px-1 py-2 text-center text-[10px] text-slate-300"
                      >
                        –
                      </td>
                    );
                  }

                  if (summary.isHoliday) {
                    return (
                      <td
                        key={date}
                        className="border-r border-[#DDE3EC]/80 bg-amber-50/70 px-1 py-2 text-center text-[10px] font-semibold text-amber-700"
                      >
                        F
                      </td>
                    );
                  }

                  return (
                    <td
                      key={date}
                      className="border-r border-[#DDE3EC]/80 px-1 py-2 text-center"
                    >
                      {summary.warningZeroCount > 0 ? (
                        <span
                          className="inline-flex items-center gap-0.5 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs"
                          title={`${summary.warningZeroCount} geplante Schicht(en) mit 0 Mitarbeitern durch Urlaub/Krankheit`}
                        >
                          <AlertTriangle className="h-3 w-3" />
                          {summary.warningZeroCount}
                        </span>
                      ) : summary.totalActive > 0 ? (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          {summary.totalActive}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-300">0</span>
                      )}
                    </td>
                  );
                })}
              </tr>

              {/* Expanded Matrix Rows: Strict Order BO1, BO2 | Divider | F, FF, S, M (, IND) */}
              {showMatrixRows &&
                matrixTemplates.map((mt, idx) => {
                  const prevIsBackoffice = idx > 0 && matrixTemplates[idx - 1].isBackoffice;
                  const showDivider = prevIsBackoffice && !mt.isBackoffice;

                  return (
                    <Fragment key={mt.templateId}>
                      <tr
                        className={`border-t ${
                          showDivider ? 'border-t-2 border-t-[#003B7A]/30' : 'border-t-[#DDE3EC]/70'
                        } bg-white text-xs`}
                      >
                        <td className="sticky left-0 z-10 border-r border-[#DDE3EC] bg-white px-3 py-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="inline-flex min-w-[34px] items-center justify-center rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                                style={{ backgroundColor: mt.color }}
                              >
                                {mt.shortCode}
                              </span>
                              <span className="truncate text-[11px] font-semibold text-slate-700">
                                {mt.name}
                              </span>
                            </div>
                            {mt.startTime && (
                              <span className="hidden text-[10px] text-slate-400 sm:inline">
                                {mt.startTime}
                              </span>
                            )}
                          </div>
                        </td>

                        {visibleDates.map((date) => {
                          const summary = summariesByDate.get(date);
                          const countEntry = summary?.countsByTemplate.find(
                            (c) => c.templateId === mt.templateId,
                          );
                          const weekday = getIsoWeekday(date);
                          const isWeekend = weekday === 6 || weekday === 7;

                          if (!countEntry || summary?.isHoliday) {
                            return (
                              <td
                                key={date}
                                className={`border-r border-[#DDE3EC]/70 px-1 py-1.5 text-center text-[10px] text-slate-300 ${
                                  summary?.isHoliday ? 'bg-amber-50/40' : isWeekend ? 'bg-slate-50' : ''
                                }`}
                              >
                                –
                              </td>
                            );
                          }

                          if (countEntry.isWarningZero) {
                            return (
                              <td
                                key={date}
                                className="border-r border-[#DDE3EC]/70 bg-rose-50 px-1 py-1 text-center"
                                title={`Warnung: ${mt.name} am ${date} geplant, aber durch Urlaub/Krankheit mit 0 Mitarbeitern besetzt!`}
                              >
                                <span className="inline-flex items-center gap-0.5 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                                  <AlertTriangle className="h-2.5 w-2.5" />0
                                </span>
                              </td>
                            );
                          }

                          return (
                            <td
                              key={date}
                              className={`border-r border-[#DDE3EC]/70 px-1 py-1 text-center text-[11px] font-semibold ${
                                isWeekend ? 'bg-slate-50 text-slate-400' : 'text-slate-700'
                              }`}
                            >
                              {countEntry.activeCount > 0 ? (
                                <span>{countEntry.activeCount}</span>
                              ) : (
                                <span className="font-normal text-slate-300">–</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    </Fragment>
                  );
                })}
            </tfoot>
          </table>
        </div>

        {/* Legend Bar */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#DDE3EC] bg-slate-50/80 px-4 py-2.5 text-[11px] text-slate-600">
          <span className="font-bold text-[#003B7A]">Legende (inkl. 30 Min. Pause):</span>
          {orderedTemplates.map((tpl) => (
            <span key={tpl.id} className="inline-flex items-center gap-1.5">
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                style={{ backgroundColor: tpl.color }}
              >
                {tpl.shortCode}
              </span>
              <span>
                {tpl.name} ({tpl.startTime}–{tpl.endTime})
              </span>
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
              style={{ backgroundColor: CUSTOM_SHIFT_COLOR }}
            >
              IND
            </span>
            <span>Individuell</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded bg-[#60ACE3] px-1.5 py-0.5 text-[10px] font-bold text-white">
              HO
            </span>
            <span>Homeoffice</span>
          </span>
          <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>0 besetzt (Ausfall durch Urlaub/Krankheit)</span>
          </span>
        </div>
      </div>

      {/* Cell Edit / Detail Modal */}
      {selectedCell && (
        <ShiftCellModal
          employee={selectedCell.employee}
          date={selectedCell.date}
          effective={selectedCell.effective}
          templates={shifts.templates}
          currentUser={currentUser}
          onClose={() => setSelectedCell(null)}
          onSave={onSaveAssignment}
          onDelete={onDeleteAssignment}
          onRequestSwap={(swapDate) => onOpenSwapModal(swapDate)}
        />
      )}

      {showIcsModal && (
        <CalendarExportModal
          mode={mode}
          currentUserId={currentUser.id}
          teams={teams}
          employees={employees}
          absences={absences}
          settings={settings}
          shifts={shifts}
          initialYear={year}
          initialTeamId={selectedTeamId}
          initialScope="employee"
          initialIncludeShifts={true}
          initialSection="ics"
          onClose={() => setShowIcsModal(false)}
        />
      )}
    </div>
  );
}
